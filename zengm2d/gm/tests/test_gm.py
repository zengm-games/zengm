"""Tests de l'adaptateur GM — une seule commande : python3 -m unittest discover -s tests -v"""
from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from contract import (  # noqa: E402
    ADAPTER_VERSION,
    DECISION_FIELDS,
    FranchiseContext,
    InvalidDecisionError,
    validate_context,
    validate_decision,
)
from journal import read_journal  # noqa: E402
from policy import GmPolicy, GmPolicyConfig  # noqa: E402
from rules import rules_decision  # noqa: E402

CONTENDER = {
    "schema": "zengm2d.gm-context.v1",
    "teamId": 0,
    "abbrev": "WIN",
    "wins": 48,
    "losses": 20,
    "winPct": 0.706,
    "gamesLeft": 14,
    "finances": {"capSpace": 9000, "payroll": 150000, "luxuryTaxLine": 168000},
    "roster": {"size": 14, "avgAge": 27.5, "coreAge": 28.0, "starOvr": 68, "injuredCount": 1, "draftPicksNext": 2},
    "phase": "regular",
}
REBUILDING = {
    "teamId": 1,
    "abbrev": "REB",
    "wins": 14,
    "losses": 55,
    "gamesLeft": 13,
    "finances": {"capSpace": 32000, "payroll": 96000, "luxuryTaxLine": 168000},
    "roster": {"size": 12, "avgAge": 22.4, "coreAge": 23.1, "starOvr": 55, "injuredCount": 1, "draftPicksNext": 6},
}
DEPLETED = {
    "teamId": 2,
    "abbrev": "DEP",
    "wins": 30,
    "losses": 38,
    "gamesLeft": 14,
    "finances": {"capSpace": -4000, "payroll": 172000, "luxuryTaxLine": 168000},
    "roster": {"size": 7, "avgAge": 28.9, "coreAge": 29.4, "starOvr": 63, "injuredCount": 4, "draftPicksNext": 1},
}


class TestContract(unittest.TestCase):
    def test_context_valide(self) -> None:
        ctx = validate_context(CONTENDER)
        self.assertEqual(ctx.abbrev, "WIN")
        self.assertAlmostEqual(ctx.win_pct, 48 / 68, places=4)
        self.assertTrue(ctx.context_hash())

    def test_context_invalide_rejete(self) -> None:
        with self.assertRaises(InvalidDecisionError):
            validate_context({"teamId": 0})
        with self.assertRaises(InvalidDecisionError):
            validate_context({"teamId": 0, "abbrev": "X", "wins": -3, "losses": 1})
        with self.assertRaises(InvalidDecisionError):
            validate_context("pas un objet")

    def test_decision_valide(self) -> None:
        decision = validate_decision(
            {"answers": {"strategy": "contend", "tradeFocus": "star", "cap_move": "stand_pat", "rotation": "win_now"}}
        )
        self.assertEqual(decision.strategy, "contend")
        self.assertEqual(decision.trade_focus, "star")

    def test_decision_malformee_rejetee(self) -> None:
        with self.assertRaises(InvalidDecisionError):  # valeur hors choix
            validate_decision({"answers": {"strategy": "galaxy_brain", "trade_focus": "star", "cap_move": "stand_pat", "rotation": "win_now"}})
        with self.assertRaises(InvalidDecisionError):  # champ manquant
            validate_decision({"answers": {"strategy": "contend"}})
        with self.assertRaises(InvalidDecisionError):  # type invalide
            validate_decision({"answers": []})

    def test_tous_les_champs_du_contrat(self) -> None:
        answers = {name: criteria[0] for name, criteria in DECISION_FIELDS.items()}
        decision = validate_decision({"answers": answers})
        self.assertEqual(decision.strategy, "contend")


class TestRules(unittest.TestCase):
    def test_prétendant_et_reconstruction_different(self) -> None:
        contender = rules_decision(validate_context(CONTENDER))
        rebuilder = rules_decision(validate_context(REBUILDING))
        self.assertEqual(contender.strategy, "contend")
        self.assertEqual(rebuilder.strategy, "rebuild")
        self.assertNotEqual(contender.trade_focus, rebuilder.trade_focus)

    def test_equipe_decimee_développe_les_jeunes(self) -> None:
        depleted = rules_decision(validate_context(DEPLETED))
        self.assertEqual(depleted.rotation, "develop_youth")
        self.assertEqual(depleted.trade_focus, "depth")

    def test_deterministe(self) -> None:
        a = rules_decision(validate_context(CONTENDER)).to_dict()
        b = rules_decision(validate_context(CONTENDER)).to_dict()
        a.pop("latencyMs", None)
        b.pop("latencyMs", None)
        self.assertEqual(a, b)


class TestPolicy(unittest.TestCase):
    def test_repli_sur_regles_si_modele_absent(self) -> None:
        policy = GmPolicy(GmPolicyConfig(backend="laya", journal=False))
        if policy.backend == "laya":
            self.skipTest("modele laya disponible : le repli n'est pas exerce")
        decision = policy.decide(validate_context(CONTENDER))
        self.assertEqual(decision.source, "fallback")
        self.assertIn(decision.strategy, DECISION_FIELDS["strategy"])
        self.assertTrue(decision.note)

    def test_journal_persistant(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            journal = Path(tmp) / "journal.jsonl"
            policy = GmPolicy(GmPolicyConfig(backend="rules"))
            policy.decide(validate_context(CONTENDER), outcome="won_series", journal_path=journal)
            policy.decide(validate_context(REBUILDING), outcome="missed_playoffs", journal_path=journal)
            entries = read_journal(journal)
            self.assertEqual(len(entries), 2)
            first = entries[0]
            for key in ("timestamp", "contextHash", "context", "decision", "versions", "outcome"):
                self.assertIn(key, first)
            self.assertEqual(first["versions"]["adapter"], ADAPTER_VERSION)
            self.assertEqual(first["decision"]["decision"]["strategy"], "contend")

    def test_reproductibilite_meme_entree_memes_decisions(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            journal = Path(tmp) / "j.jsonl"
            first = GmPolicy(GmPolicyConfig(backend="rules")).decide(validate_context(CONTENDER), journal_path=journal).to_dict()
            second = GmPolicy(GmPolicyConfig(backend="rules")).decide(validate_context(CONTENDER), journal_path=journal).to_dict()
            first.pop("latencyMs", None)
            second.pop("latencyMs", None)
            self.assertEqual(first, second)

    def test_sortie_invalide_du_modele_est_rejetee_et_repliee(self) -> None:
        class BrokenAgent:
            def predict(self, text, questions):  # sortie volontairement invalide
                return {"answers": {"strategy": "n'importe quoi"}}

        policy = GmPolicy(GmPolicyConfig(backend="rules", journal=False))
        policy._agent = BrokenAgent()  # simule un modele charge mais defectueux
        decision = policy.decide(validate_context(CONTENDER))
        self.assertEqual(decision.source, "fallback")
        self.assertIn("repli", decision.note.lower())

    def test_timeout_declenche_le_repli(self) -> None:
        class SlowAgent:
            def predict(self, text, questions):
                import time

                time.sleep(0.05)
                return {"answers": {name: criteria[0] for name, criteria in DECISION_FIELDS.items()}}

        policy = GmPolicy(GmPolicyConfig(backend="rules", timeout_s=0.001, journal=False))
        policy._agent = SlowAgent()
        decision = policy.decide(validate_context(CONTENDER))
        self.assertEqual(decision.source, "fallback")
        self.assertIn("Timeout", decision.note)


class TestCLI(unittest.TestCase):
    def test_cli_state_vers_decision(self) -> None:
        import subprocess

        with tempfile.TemporaryDirectory() as tmp:
            state_path = Path(tmp) / "state.json"
            state_path.write_text(json.dumps(REBUILDING), encoding="utf-8")
            completed = subprocess.run(
                [sys.executable, str(Path(__file__).resolve().parents[1] / "decide.py"), "--state", str(state_path), "--backend", "rules"],
                capture_output=True,
                text=True,
            )
            self.assertEqual(completed.returncode, 0, completed.stderr)
            payload = json.loads(completed.stdout)
            self.assertEqual(payload["decision"]["strategy"], "rebuild")
            self.assertEqual(payload["schema"], "zengm2d.gm-decision.v1")

    def test_cli_etat_corrompu(self) -> None:
        import subprocess

        with tempfile.TemporaryDirectory() as tmp:
            state_path = Path(tmp) / "bad.json"
            state_path.write_text("{ pas du json", encoding="utf-8")
            completed = subprocess.run(
                [sys.executable, str(Path(__file__).resolve().parents[1] / "decide.py"), "--state", str(state_path)],
                capture_output=True,
                text=True,
            )
            self.assertEqual(completed.returncode, 2)
            self.assertIn("illisible", completed.stderr)


if __name__ == "__main__":
    unittest.main()
