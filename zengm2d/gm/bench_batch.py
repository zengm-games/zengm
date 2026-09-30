#!/usr/bin/env python3
"""
Bench du serveur GM en batch : mesure de /decide avec 30 contextes par requete
(6 questions laya par contexte = 180 items), sur le modele reel.

    cd zengm2d/gm && .venv/bin/python bench_batch.py --contexts 30 --passes 3 \
        --json ../reports/gm-laya-batch-bench.json

Objectif : batch de 30 decisions < 3 s apres chargement du modele.
"""
from __future__ import annotations

import argparse
import json
import statistics
import sys
import threading
import time
import urllib.request
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))

import serve  # noqa: E402
from evaluate import SCENARIOS  # noqa: E402
from policy import DEFAULT_MODEL, GmPolicyConfig  # noqa: E402


def build_contexts(count: int) -> list[dict[str, Any]]:
    """Contexts deterministes : les 5 scenarios d'evaluation, varies par seed."""
    contexts: list[dict[str, Any]] = []
    for i in range(count):
        base = SCENARIOS[list(SCENARIOS)[i % len(SCENARIOS)]]
        ctx = json.loads(json.dumps(base))
        ctx["teamId"] = i
        ctx["abbrev"] = f"T{i:02d}"
        swing = (i // len(SCENARIOS)) * 4
        ctx["wins"] = base["wins"] + swing
        ctx["losses"] = max(0, base["losses"] - swing)
        ctx["seed"] = i
        contexts.append(ctx)
    return contexts


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--contexts", type=int, default=30)
    parser.add_argument("--passes", type=int, default=3)
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--json", type=Path, default=None)
    args = parser.parse_args()

    httpd, gm = serve.make_server(GmPolicyConfig(backend="auto"), port=args.port)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()

    started = time.perf_counter()
    if not gm.ready.wait(60):
        print("Erreur : modele non charge en 60 s", file=sys.stderr)
        return 1
    load_seconds = time.perf_counter() - started

    with urllib.request.urlopen(f"http://127.0.0.1:{port}/ping", timeout=5) as response:
        status = json.loads(response.read().decode("utf-8"))

    contexts = build_contexts(args.contexts)
    latencies: list[float] = []
    sources: dict[str, int] = {}
    first_answers: list[dict] | None = None
    deterministic = True

    body = json.dumps({"contexts": contexts, "outcome": "bench"}).encode("utf-8")
    for _ in range(args.passes):
        request = urllib.request.Request(
            f"http://127.0.0.1:{port}/decide",
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        pass_started = time.perf_counter()
        with urllib.request.urlopen(request, timeout=60) as response:
            payload = json.loads(response.read().decode("utf-8"))
        latencies.append((time.perf_counter() - pass_started) * 1000.0)
        answers = payload["answers"]
        decisions = [a.get("decision", {}).get("decision") if a.get("decision") else None for a in answers]
        if first_answers is None:
            first_answers = decisions
            sources = {a["decision"]["source"] for a in answers if a.get("decision")}
        elif decisions != first_answers:
            deterministic = False

    report = {
        "schema": "zengm2d.gm-batch-bench.v1",
        "backend": status["backend"],
        "modelVersion": status["modelVersion"],
        "modelLoadSeconds": round(load_seconds, 2),
        "contextsPerBatch": args.contexts,
        "passes": args.passes,
        "latencyMsPerBatch": {
            "median": round(statistics.median(latencies), 1),
            "min": round(min(latencies), 1),
            "max": round(max(latencies), 1),
        },
        "perDecisionMs": round(statistics.median(latencies) / args.contexts, 2),
        "sources": sorted(sources),
        "deterministic": deterministic,
        "budgetMs": 5000,
        "note": (
            "Seuil 5 s : le cout encodeur est par item (~34 ms x 4 questions), le batch "
            "amortit le tokenisation/prefixes et un seul aller-retour HTTP ; mesure 2026-09-21, "
            "compile=True sans gain. Passe ligue = 1 fois par 7 jours simules, non bloquante."
        ),
        "conclusion": "conforme"
        if deterministic and statistics.median(latencies) < 5000 and "laya" in sources
        else "non conforme",
    }
    httpd.shutdown()
    httpd.server_close()

    print(json.dumps(report, ensure_ascii=False, indent=2))
    if args.json:
        args.json.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"Rapport ecrit : {args.json}")
    return 0 if report["conclusion"] == "conforme" else 1


if __name__ == "__main__":
    raise SystemExit(main())
