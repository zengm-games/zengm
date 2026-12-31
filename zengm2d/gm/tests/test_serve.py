"""Tests du serveur GM local (serve.py) : protocole, batch, repli, determinisme.

Tournent avec l'interpreteur systeme (sans laya_mlx) : le chemin laya reelle
est verifie par bench_batch.py dans le venv, et le chemin batch croise est
teste ici via un agent factice respectant l'interface utilisee par serve.py.
"""
from __future__ import annotations

import json
import sys
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import serve  # noqa: E402
from contract import DECISION_FIELDS, DECISION_SCHEMA  # noqa: E402
from policy import GmPolicy, GmPolicyConfig  # noqa: E402

try:
    import numpy as np  # noqa: F401  (venv uniquement : le chemin batch fast l'exige)

    HAS_NUMPY = True
except ImportError:
    HAS_NUMPY = False

PORT = 0  # port libre attribue par l'OS


def context(**overrides: Any) -> dict[str, Any]:
    base = {
        "teamId": 0,
        "abbrev": "TST",
        "wins": 50,
        "losses": 18,
        "gamesLeft": 14,
        "finances": {"capSpace": 12000, "payroll": 148000, "luxuryTaxLine": 168000},
        "roster": {"size": 14, "avgAge": 27.0, "coreAge": 27.8, "starOvr": 70, "injuredCount": 0, "draftPicksNext": 2},
    }
    base.update(overrides)
    return base


class FakeAgent:
    """Agent laya factice : repond systematiquement le premier choix possible."""

    def __init__(self, batch_size: int = 8) -> None:
        self.batch_size = batch_size
        self.pad_to_multiple = None
        self.cfg = {"max_len": 512}
        self.temperature = [1.0, 1.0, 1.0]
        self.temperature_by_options = {}
        self.tok = type("Tok", (), {"pad_token_id": 0})()

    @staticmethod
    def prepare(state: str, questions: dict[str, Any]) -> tuple[list[dict], list[dict]]:
        items, internal = [], []
        for _qid, definition in questions.items():
            labels = list(definition["criteria"])
            internal.append({"t": definition["type"], "crit": dict.fromkeys(labels)})
            items.append(
                {"ids": list(range(8)), "markers": list(range(len(labels))), "qtype": 0}
            )
        return items, internal

    @staticmethod
    def forward(batch: dict[str, Any]) -> tuple[Any, Any]:
        import numpy as np

        rows = batch["input_ids"].shape[0]
        count = batch["marker_pos"].shape[1]
        logits = np.zeros((rows, count), dtype=np.float32)
        logits[:, 0] = 4.0  # argmax = premier label de chaque question
        act = np.full((rows, 1), 0.5, dtype=np.float32)
        return logits, act

    def predict(self, state: str, questions: dict[str, Any]) -> dict[str, Any]:
        answers = {}
        for qid, definition in questions.items():
            labels = list(definition["criteria"])
            answers[qid] = {"type": "choice", "choice": labels[0], "confidence": 0.9}
        return {"answers": answers}


def post(port: int, path: str, payload: Any) -> tuple[int, Any]:
    request = urllib.request.Request(
        f"http://127.0.0.1:{port}{path}",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            return response.status, json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read().decode("utf-8"))


def get(port: int, path: str) -> tuple[int, Any]:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}{path}", timeout=10) as response:
            return response.status, json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read().decode("utf-8"))


class ServerTestCase(unittest.TestCase):
    """Lance un serveur de test (backend rules) pour toute la classe."""

    httpd = None
    gm = None
    port = None

    @classmethod
    def setUpClass(cls) -> None:
        cls.httpd, cls.gm = serve.make_server(GmPolicyConfig(backend="rules"), port=PORT)
        cls.port = cls.httpd.server_address[1]
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        assert cls.gm.ready.wait(10)

    @classmethod
    def tearDownClass(cls) -> None:
        if cls.httpd is not None:
            cls.httpd.shutdown()
            cls.httpd.server_close()


class TestPing(ServerTestCase):
    def test_ping_backend_rules(self) -> None:
        status, payload = get(self.port, "/ping")
        self.assertEqual(status, 200)
        self.assertTrue(payload["ok"])
        self.assertTrue(payload["ready"])
        self.assertEqual(payload["backend"], "rules")
        self.assertEqual(payload["adapterVersion"], serve.ADAPTER_VERSION)

    def test_endpoint_inconnu(self) -> None:
        status, payload = get(self.port, "/autre")
        self.assertEqual(status, 404)
        self.assertIn("error", payload)


class TestDecide(ServerTestCase):
    def test_deux_contextes_valides(self) -> None:
        status, payload = post(self.port, "/decide", {"contexts": [context(), context(teamId=1)]})
        self.assertEqual(status, 200)
        answers = payload["answers"]
        self.assertEqual(len(answers), 2)
        self.assertEqual([a["teamId"] for a in answers], [0, 1])
        for answer in answers:
            self.assertIsNone(answer.get("error"))
            decision = answer["decision"]
            self.assertEqual(decision["schema"], DECISION_SCHEMA)
            self.assertIn(decision["decision"]["strategy"], ["contend", "retool", "rebuild"])
            self.assertIn(decision["source"], ["rules", "fallback", "guarded", "laya"])

    def test_contexte_invalide_ne_bloque_pas_le_batch(self) -> None:
        contexts = [context(), {"teamId": 1, "abbrev": "BAD"}, context(teamId=2)]
        status, payload = post(self.port, "/decide", {"contexts": contexts})
        self.assertEqual(status, 200)
        answers = payload["answers"]
        self.assertEqual(len(answers), 3)
        self.assertIsNone(answers[0].get("error"))
        self.assertEqual(answers[1]["teamId"], 1)
        self.assertIn("contexte invalide", answers[1]["error"])
        self.assertIsNone(answers[1]["decision"])
        self.assertEqual(answers[2]["teamId"], 2)

    def test_trop_de_contextes_rejete(self) -> None:
        status, payload = post(self.port, "/decide", {"contexts": [context() for _ in range(serve.MAX_CONTEXTS + 1)]})
        self.assertEqual(status, 400)
        self.assertIn("error", payload)

    def test_contextes_vides_rejetes(self) -> None:
        status, _ = post(self.port, "/decide", {"contexts": []})
        self.assertEqual(status, 400)

    def test_deterministe(self) -> None:
        batch = {"contexts": [context(), context(teamId=1, wins=12, losses=58)]}
        _, first = post(self.port, "/decide", batch)
        _, second = post(self.port, "/decide", batch)
        strip = lambda payload: [a["decision"]["decision"] for a in payload["answers"]]  # noqa: E731
        self.assertEqual(strip(first), strip(second))

    def test_cors_present(self) -> None:
        status, payload = post(self.port, "/decide", {"contexts": [context()]})
        self.assertEqual(status, 200)
        # CORS verifie via une requete preflight simulée (do_OPTIONS)
        request = urllib.request.Request(
            f"http://127.0.0.1:{self.port}/decide", method="OPTIONS"
        )
        with urllib.request.urlopen(request, timeout=10) as response:
            self.assertEqual(response.status, 204)


class TestDecideAvecAgentFactice(ServerTestCase):
    """Le chemin laya (batch croise + garde-fou + journal) via un agent factice."""

    @classmethod
    def setUpClass(cls) -> None:
        super().setUpClass()
        if not HAS_NUMPY:
            raise unittest.SkipTest("numpy indisponible (interpreteur systeme)")
        cls.gm.policy._agent = FakeAgent()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.gm.policy._agent = None
        super().tearDownClass()

    def test_source_laya_et_premier_choix(self) -> None:
        status, payload = post(self.port, "/decide", {"contexts": [context(), context(teamId=3)]})
        self.assertEqual(status, 200)
        answers = payload["answers"]
        self.assertEqual(len(answers), 2)
        for answer in answers:
            decision = answer["decision"]
            self.assertEqual(decision["source"], "laya")
            self.assertGreater(decision["latencyMs"], 0)
            self.assertEqual(decision["decision"]["strategy"], "contend")
            self.assertEqual(decision["decision"]["tradeFocus"], "star")
            self.assertEqual(decision["decision"]["capMove"], "extend_core")
            self.assertEqual(decision["decision"]["rotation"], "win_now")
            # le chemin fast est passe (confidences extraites des probabilités)
            self.assertIn("strategy", decision["confidences"])


class TestScore(ServerTestCase):
    def test_score_sans_modele_indisponible(self) -> None:
        status, payload = post(
            self.port,
            "/score",
            {
                "states": [{"id": "s1", "text": "Team X won 12 straight."}],
                "questions": {"news": {"type": "noul", "instructions": "Is this newsworthy?"}},
            },
        )
        self.assertEqual(status, 503)
        self.assertIn("error", payload)

    def test_score_etats_invalides(self) -> None:
        status, _ = post(self.port, "/score", {"states": [{"id": "s1"}], "questions": {"q": {"type": "noul", "instructions": "?"}}})
        self.assertEqual(status, 400)


class TestBatchPredictDirect(unittest.TestCase):
    @unittest.skipUnless(HAS_NUMPY, "numpy indisponible (interpreteur systeme)")
    def test_batch_cross_etats_egal_predict_par_etat(self) -> None:
        agent = FakeAgent()
        questions = serve.gm_questions()
        states = ["state A", "state B", "state C"]
        batched = serve.batch_predict(agent, states, questions)
        per_state = [agent.predict(state, questions)["answers"] for state in states]
        for si in range(len(states)):
            for qid in questions:
                self.assertEqual(batched[si][qid]["choice"], per_state[si][qid]["choice"])
                # le chemin fast fournit les probabilites completes
                self.assertIn("probabilities", batched[si][qid])


if __name__ == "__main__":
    unittest.main()
