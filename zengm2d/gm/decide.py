#!/usr/bin/env python3
"""
CLI de l'adaptateur GM — point de branchement du moteur de jeu ZenGM.

    python decide.py --state state.json            # une decision (JSON sur stdout)
    python decide.py --state state.json --backend rules
    python decide.py --journal                     # consulter le journal
    python decide.py --self-test                   # controle d'installation

Le contrat est stable : entree = etat de franchise (contract.CONTEXT_SCHEMA),
sortie = decision (contract.DECISION_SCHEMA). Le moteur de jeu n'envoie jamais
une decision non validee.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from contract import ADAPTER_VERSION, InvalidDecisionError, validate_context  # noqa: E402
from journal import read_journal  # noqa: E402
from policy import GmPolicy, GmPolicyConfig  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description="Adaptateur GM (laya-mlx) pour ZenGM")
    parser.add_argument("--state", type=Path, help="etat de franchise (JSON)")
    parser.add_argument("--backend", default="auto", choices=["auto", "laya", "rules"])
    parser.add_argument("--model", default="aac6fef/laya-multilingual-mlx")
    parser.add_argument("--timeout", type=float, default=1.0)
    parser.add_argument("--outcome", default="pending")
    parser.add_argument("--journal", action="store_true", help="affiche le journal des decisions")
    parser.add_argument("--self-test", action="store_true", help="verifie l'installation")
    parser.add_argument("--json", action="store_true", help="sortie JSON compacte")
    args = parser.parse_args()

    if args.journal:
        entries = read_journal(limit=20)
        print(json.dumps({"count": len(entries), "entries": entries}, ensure_ascii=False, indent=2))
        return 0

    policy = GmPolicy(GmPolicyConfig(backend=args.backend, model=args.model, timeout_s=args.timeout))

    if args.self_test:
        report = {
            "adapterVersion": ADAPTER_VERSION,
            "backend": policy.backend,
            "modelVersion": policy.model_version,
            "loadError": policy.load_error,
            "python": sys.version.split()[0],
        }
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0

    if not args.state:
        parser.error("--state requis (ou --journal / --self-test)")

    try:
        state = json.loads(args.state.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        print(f"Etat de franchise illisible : {error}", file=sys.stderr)
        return 2

    try:
        context = validate_context(state)
    except InvalidDecisionError as error:
        print(f"Etat de franchise invalide : {error}", file=sys.stderr)
        return 2

    decision = policy.decide(context, outcome=args.outcome)
    payload = decision.to_dict()
    print(json.dumps(payload, ensure_ascii=False) if args.json else json.dumps(payload, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
