#!/usr/bin/env python3
"""
Serveur GM local (laya-mlx) — pont HTTP entre le worker ZenGM (navigateur) et
l'adaptateur GM. Le worker navigateur ne peut pas lancer de processus : ce
serveur localhost est l'unique point de contact, et il charge le modele une
seule fois pour toutes les requetes.

Usage par batch pour limiter les couts : /decide accepte jusqu'a MAX_CONTEXTS
etats de franchise et mutualise l'inference laya dans des batches cross-etats
(Agent.batch_size, PrefixCache sur les prefixes de questions).

Endpoints (JSON) :
  GET  /ping     sonde de disponibilite (le worker l'interroge une fois par session)
  POST /decide   {contexts: [gm-context.v1...]} -> {answers: [{teamId, decision, error?}]}
  POST /score    {states: [{id, text}], questions: {...}} -> {answers: {id: {qid: answer}}}

Lancer :
  cd zengm2d/gm && .venv/bin/python serve.py [--port 7420] [--backend auto|rules]

Le client impose son propre timeout (AbortController) et replie sur ses regles
locales en cas de silence : ce serveur n'est jamais un point de blocage.
"""
from __future__ import annotations

import argparse
import json
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))

from contract import (  # noqa: E402
    ADAPTER_VERSION,
    DECISION_FIELDS,
    FIELD_LABELS,
    validate_context,
)
from policy import (  # noqa: E402
    DECISION_INSTRUCTIONS,
    DEFAULT_MODEL,
    GmPolicy,
    GmPolicyConfig,
)

MAX_CONTEXTS = 32
MAX_STATES = 64
MAX_BODY_BYTES = 1_000_000
MODEL_LOAD_TIMEOUT_S = 10.0  # attente du chargement avant de repondre a /decide

_BATCH_OK = True  # False si l'API laya_mlx diverge : repli predict par etat


class ModelUnavailableError(RuntimeError):
    """Le modele laya n'est pas charge (backend rules ou echec de chargement)."""


def gm_questions() -> dict[str, dict[str, Any]]:
    """Les 4 questions GM, au format laya (choix fermes + instructions metier)."""
    return {
        name: {
            "type": "choice",
            "instructions": DECISION_INSTRUCTIONS.get(name, FIELD_LABELS[name]),
            "criteria": criteria,
        }
        for name, criteria in DECISION_FIELDS.items()
    }


def _batch_predict_fast(agent: Any, states: list[str], questions: dict[str, Any]) -> list[dict]:
    """predict multi-etats : un seul passage de batches GPU pour tous les etats.

    Reproduit le decodage de Agent.system_one en s'appuyant sur ses primitives
    (prepare/forward/collate_items + temperatures de calibration).
    """
    import numpy as np

    from laya_mlx.agent import collate_items
    from laya_mlx.common import confidence_from_probs, temp_bucket

    max_length = agent.cfg.get("max_len", 512)
    items, meta = [], []
    for si, state in enumerate(states):
        state_items, state_internal = agent.prepare(state, questions)
        qids = list(questions)
        if len(state_items) != len(qids) or len(state_internal) != len(qids):
            raise AttributeError("prepare() a renvoye un nombre d'items inattendu")
        for item, qid, q in zip(state_items, qids, state_internal):
            items.append(item)
            meta.append((si, qid, q))

    answers: list[dict[str, Any]] = [{} for _ in states]
    for start in range(0, len(items), agent.batch_size):
        chunk = items[start : start + agent.batch_size]
        batch = collate_items(
            chunk,
            agent.tok.pad_token_id,
            pad_to_multiple=agent.pad_to_multiple,
            max_length=max_length,
        )
        logits, act = agent.forward(batch)
        logits, act = np.asarray(logits), np.asarray(act)
        if not np.isfinite(logits).all() or not np.isfinite(act).all():
            raise FloatingPointError("Non-finite model outputs; retry with dtype='float32'")
        act = np.exp(act - act.max(axis=-1, keepdims=True))
        act /= act.sum(axis=-1, keepdims=True)
        for row, item in enumerate(chunk):
            si, qid, q = meta[start + row]
            k, qt = len(item["markers"]), item["qtype"]
            scale = agent.temperature_by_options.get(temp_bucket(qt, k), agent.temperature[qt])
            z = logits[row, :k] / max(1e-3, float(scale))
            p = np.exp(z - z.max())
            p /= p.sum()
            answer: dict[str, Any] = {
                "type": q["t"],
                "confidence": round(confidence_from_probs(p, k), 4),
                "action": {"act_probability": round(float(act[row, 0]), 4)},
            }
            if q["t"] == "choice":
                labels = list(q["crit"])
                answer.update(
                    choice=labels[int(p.argmax())],
                    probabilities={lab: round(float(v), 4) for lab, v in zip(labels, p)},
                )
            elif q["t"] == "score":
                answer.update(
                    score=round(float((np.arange(k) * p).sum()), 4),
                    legend={str(i): value for i, value in enumerate(q["crit"])},
                    probabilities={str(i): round(float(v), 4) for i, v in enumerate(p)},
                )
            else:
                answer.update(
                    noul=round(float(p[1]), 4),
                    confidence=round(max(float(p[1]), 1.0 - float(p[1])), 4),
                )
            answers[si][qid] = answer
    return answers


def batch_predict(agent: Any, states: list[str], questions: dict[str, Any]) -> list[dict]:
    """Batch cross-etats ; degrade en predict par etat si l'API laya a change."""
    global _BATCH_OK
    if _BATCH_OK:
        try:
            return _batch_predict_fast(agent, states, questions)
        except (AttributeError, ImportError, ModuleNotFoundError):
            _BATCH_OK = False  # API laya_mlx divergente : chemin lent mais sur
    return [agent.predict(state, questions)["answers"] for state in states]


class GmServer:
    """Etat partage : chargement du modele en tache de fond, inference serialisee."""

    def __init__(self, config: GmPolicyConfig) -> None:
        self.config = config
        self.policy: GmPolicy | None = None
        self.ready = threading.Event()
        self.lock = threading.Lock()
        self.loaded_at: float | None = None

    def load(self) -> None:
        started = time.perf_counter()
        self.policy = GmPolicy(self.config)
        self.loaded_at = time.perf_counter() - started
        self.ready.set()

    def start_loading(self) -> None:
        threading.Thread(target=self.load, daemon=True).start()

    def wait_ready(self) -> GmPolicy | None:
        self.ready.wait(MODEL_LOAD_TIMEOUT_S)
        return self.policy

    def status(self) -> dict[str, Any]:
        policy = self.policy
        return {
            "ok": True,
            "ready": self.ready.is_set(),
            "backend": policy.backend if policy else None,
            "modelVersion": policy.model_version if policy else None,
            "adapterVersion": ADAPTER_VERSION,
            "loadError": policy.load_error if policy else None,
            "loadSeconds": round(self.loaded_at, 2) if self.loaded_at else None,
        }

    def decide_batch(self, contexts: list[Any], outcome: str) -> list[dict[str, Any]]:
        """Decisions pour un batch de contextes bruts (jamais d'exception)."""
        policy = self.wait_ready()
        if policy is None:
            raise TimeoutError("modele non charge a temps")

        parsed: list[Any] = []
        errors: list[str | None] = []
        for raw in contexts:
            try:
                parsed.append(validate_context(raw))
                errors.append(None)
            except Exception as error:
                parsed.append(None)
                errors.append(str(error))

        valid = [(i, ctx) for i, ctx in enumerate(parsed) if ctx is not None]
        results: list[dict[str, Any]] = [{} for _ in contexts]
        for i, error in enumerate(errors):
            if error is not None:
                results[i] = {
                    "teamId": contexts[i].get("teamId", -1) if isinstance(contexts[i], dict) else -1,
                    "decision": None,
                    "error": f"contexte invalide : {error}",
                }

        if valid and policy.agent is not None:
            questions = gm_questions()
            states = [ctx.to_prompt_text() for _, ctx in valid]
            started = time.perf_counter()
            with self.lock:
                answers = batch_predict(policy.agent, states, questions)
            elapsed_ms = (time.perf_counter() - started) * 1000.0
            per_state_ms = round(elapsed_ms / len(states), 2)
            for (i, ctx), answer in zip(valid, answers):
                raw_payload = {"answers": answer, "source": "laya", "latencyMs": per_state_ms}
                decision = policy.decide(ctx, outcome=outcome, raw=raw_payload)
                results[i] = {"teamId": ctx.team_id, "decision": decision.to_dict()}
        else:
            # Pas de modele : chaque contexte passe par le repli regles de GmPolicy.
            for i, ctx in valid:
                decision = policy.decide(ctx, outcome=outcome)
                results[i] = {"teamId": ctx.team_id, "decision": decision.to_dict()}
        return results

    def score_batch(self, states: list[dict[str, str]], questions: dict[str, Any]) -> dict[str, Any]:
        """Scoring narratif brut (noul/score/choice) pour des textes candidats."""
        policy = self.wait_ready()
        if policy is None:
            raise TimeoutError("modele non charge a temps")
        if policy.agent is None:
            raise ModelUnavailableError("modele laya indisponible : scoring indisponible")
        with self.lock:
            answers = batch_predict(policy.agent, [s["text"] for s in states], questions)
        return {state["id"]: answer for state, answer in zip(states, answers)}


class GmRequestHandler(BaseHTTPRequestHandler):
    server_version = "zengm2d-gm/1.0"
    gm: GmServer

    def _send_json(self, payload: dict[str, Any], status: int = 200) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:  # noqa: N802 (API http.server)
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Max-Age", "600")
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802 (API http.server)
        if self.path.rstrip("/") == "/ping":
            self._send_json(self.gm.status())
        else:
            self._send_json({"error": "endpoint inconnu (GET /ping uniquement)"}, 404)

    def do_POST(self) -> None:  # noqa: N802 (API http.server)
        try:
            length = int(self.headers.get("Content-Length", 0))
            if length <= 0 or length > MAX_BODY_BYTES:
                self._send_json({"error": "corps de requete absent ou trop volumineux"}, 413)
                return
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            if not isinstance(body, dict):
                raise ValueError("objet JSON attendu")

            if self.path.rstrip("/") == "/decide":
                contexts = body.get("contexts")
                if not isinstance(contexts, list) or not contexts:
                    self._send_json({"error": "`contexts` (liste non vide) requis"}, 400)
                    return
                if len(contexts) > MAX_CONTEXTS:
                    self._send_json(
                        {"error": f"maximum {MAX_CONTEXTS} contextes par requete"}, 400
                    )
                    return
                outcome = str(body.get("outcome", "worker"))
                self._send_json({"answers": self.gm.decide_batch(contexts, outcome)})
            elif self.path.rstrip("/") == "/score":
                states = body.get("states")
                questions = body.get("questions")
                if (
                    not isinstance(states, list)
                    or not states
                    or len(states) > MAX_STATES
                    or not all(isinstance(s, dict) and "id" in s and "text" in s for s in states)
                ):
                    self._send_json(
                        {"error": f"`states` requis (liste de {{id, text}}, max {MAX_STATES})"}, 400
                    )
                    return
                if not isinstance(questions, dict) or not questions:
                    self._send_json({"error": "`questions` (dict de definitions laya) requis"}, 400)
                    return
                self._send_json({"answers": self.gm.score_batch(states, questions)})
            else:
                self._send_json({"error": "endpoint inconnu (POST /decide ou /score)"}, 404)
        except TimeoutError as error:
            self._send_json({"error": str(error)}, 503)
        except ModelUnavailableError as error:
            self._send_json({"error": str(error)}, 503)
        except Exception as error:  # le serveur ne meurt jamais sur une requete
            self._send_json({"error": f"{type(error).__name__}: {error}"}, 500)

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        sys.stderr.write("[gm-serve] %s\n" % (format % args))


def make_server(config: GmPolicyConfig, port: int = 7420) -> tuple[ThreadingHTTPServer, GmServer]:
    """Fabrique reutilisee par les tests (port 0 = port libre)."""
    gm = GmServer(config)
    handler = type("BoundGmRequestHandler", (GmRequestHandler,), {"gm": gm})
    httpd = ThreadingHTTPServer(("127.0.0.1", port), handler)
    httpd.daemon_threads = True
    gm.start_loading()
    return httpd, gm


def main() -> int:
    parser = argparse.ArgumentParser(description="Serveur GM local (laya-mlx) pour ZenGM")
    parser.add_argument("--port", type=int, default=7420)
    parser.add_argument("--backend", default="auto", choices=["auto", "laya", "rules"])
    parser.add_argument("--model", default=DEFAULT_MODEL)
    parser.add_argument("--timeout", type=float, default=1.0)
    parser.add_argument("--no-journal", action="store_true")
    args = parser.parse_args()

    httpd, gm = make_server(
        GmPolicyConfig(
            backend=args.backend,
            model=args.model,
            timeout_s=args.timeout,
            journal=not args.no_journal,
        ),
        port=args.port,
    )
    print(
        f"[gm-serve] ecoute sur http://127.0.0.1:{args.port} "
        f"(chargement du modele en tache de fond : {args.model})",
        flush=True,
    )
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
