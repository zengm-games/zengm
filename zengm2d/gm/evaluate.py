#!/usr/bin/env python3
"""
Evaluation de l'adaptateur GM (spec GM) :
  1. scenarios contrastes : les decisions doivent DIFFERER selon le contexte ;
  2. criteres metier : conformite aux regles, budget, absence de choix absurde ;
  3. comparaison a la reference (regles deterministes) ;
  4. mesures de latence et d'empreinte memoire sur la machine cible ;
  5. reproductibilite : deux passes, memes decisions.

    python3 evaluate.py [--backend auto|rules] [--json report.json]
"""
from __future__ import annotations

import argparse
import json
import resource
import statistics
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from contract import validate_context  # noqa: E402
from policy import GmPolicy, GmPolicyConfig  # noqa: E402
from rules import rules_decision  # noqa: E402

SCENARIOS: dict[str, dict] = {
    "contender_riche": {
        "teamId": 0, "abbrev": "WIN", "wins": 50, "losses": 18, "gamesLeft": 14,
        "finances": {"capSpace": 12000, "payroll": 148000, "luxuryTaxLine": 168000},
        "roster": {"size": 14, "avgAge": 27.0, "coreAge": 27.8, "starOvr": 70, "injuredCount": 0, "draftPicksNext": 2},
    },
    "contender_pauvre": {
        "teamId": 1, "abbrev": "PVD", "wins": 46, "losses": 22, "gamesLeft": 14,
        "finances": {"capSpace": -9000, "payroll": 175000, "luxuryTaxLine": 168000},
        "roster": {"size": 13, "avgAge": 29.5, "coreAge": 30.6, "starOvr": 66, "injuredCount": 2, "draftPicksNext": 0},
    },
    "reconstruction_jeune": {
        "teamId": 2, "abbrev": "REB", "wins": 12, "losses": 58, "gamesLeft": 12,
        "finances": {"capSpace": 34000, "payroll": 92000, "luxuryTaxLine": 168000},
        "roster": {"size": 13, "avgAge": 21.8, "coreAge": 22.5, "starOvr": 54, "injuredCount": 1, "draftPicksNext": 7},
    },
    "effectif_decime": {
        "teamId": 3, "abbrev": "DEP", "wins": 28, "losses": 40, "gamesLeft": 14,
        "finances": {"capSpace": 2000, "payroll": 160000, "luxuryTaxLine": 168000},
        "roster": {"size": 7, "avgAge": 28.2, "coreAge": 29.0, "starOvr": 62, "injuredCount": 4, "draftPicksNext": 1},
    },
    "fin_de_saison_mediane": {
        "teamId": 4, "abbrev": "MED", "wins": 34, "losses": 34, "gamesLeft": 14,
        "finances": {"capSpace": 6000, "payroll": 152000, "luxuryTaxLine": 168000},
        "roster": {"size": 14, "avgAge": 26.4, "coreAge": 27.1, "starOvr": 61, "injuredCount": 1, "draftPicksNext": 3},
    },
}


def business_checks(scenario: str, ctx, decision) -> list[str]:
    """Criteres metier (memes invariants que le garde-fou de policy.py)."""
    from rules import business_violations

    return [f"{scenario}: {p}" for p in business_violations(ctx, decision)]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--backend", default="auto", choices=["auto", "laya", "rules"])
    parser.add_argument("--timeout", type=float, default=1.0)
    parser.add_argument("--json", type=Path, default=None)
    args = parser.parse_args()

    policy = GmPolicy(GmPolicyConfig(backend=args.backend, timeout_s=args.timeout, journal=False))

    rows = []
    problems: list[str] = []
    latencies: list[float] = []
    decisions: dict[str, dict] = {}

    for name, raw in SCENARIOS.items():
        ctx = validate_context(raw)
        started = time.perf_counter()
        decision = policy.decide(ctx)
        elapsed_ms = (time.perf_counter() - started) * 1000.0
        latencies.append(elapsed_ms)
        baseline = rules_decision(ctx)
        decisions[name] = decision.to_dict()["decision"]
        problems.extend(business_checks(name, ctx, decision))
        rows.append({
            "scenario": name,
            "record": f"{ctx.wins}-{ctx.losses}",
            "winPct": round(ctx.win_pct, 3),
            "overTax": ctx.to_dict()["finances"]["overTax"],
            "injured": ctx.injured_count,
            "decision": decision.to_dict()["decision"],
            "baseline": baseline.to_dict()["decision"],
            "agreesWithRules": decision.to_dict()["decision"] == baseline.to_dict()["decision"],
            "source": decision.source,
            "latencyMs": round(elapsed_ms, 2),
        })

    # 1. Les decisions different-elles selon le contexte ?
    distinct = len({json.dumps(d, sort_keys=True) for d in decisions.values()})
    contaminated = distinct < 3
    if contaminated:
        problems.append(f"decisions trop uniformes : {distinct} combinaisons distinctes pour {len(decisions)} contextes")

    # 2. Reproductibilite : deuxieme passe
    second = {name: policy.decide(validate_context(raw)).to_dict()["decision"] for name, raw in SCENARIOS.items()}
    reproducible = second == decisions
    if not reproducible:
        problems.append("reproductibilite : la seconde passe differe de la premiere")

    peak_rss_mb = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / (1024 * 1024 if sys.platform == "darwin" else 1024)

    report = {
        "schema": "zengm2d.gm-eval.v1",
        "backend": policy.backend,
        "modelVersion": policy.model_version,
        "loadError": policy.load_error,
        "scenarios": rows,
        "distinctDecisions": distinct,
        "reproducible": reproducible,
        "latencyMs": {
            "median": round(statistics.median(latencies), 2),
            "p95": round(sorted(latencies)[max(0, int(len(latencies) * 0.95) - 1)], 2),
            "max": round(max(latencies), 2),
            "budgetMs": args.timeout * 1000,
        },
        "peakRssMb": round(peak_rss_mb, 1),
        "businessViolations": problems,
        "conclusion": "conforme" if not problems and reproducible and not contaminated else "non conforme",
    }

    if args.json:
        args.json.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"Rapport ecrit : {args.json}")
    print(json.dumps({k: report[k] for k in ("backend", "modelVersion", "distinctDecisions", "reproducible", "latencyMs", "peakRssMb", "conclusion")}, ensure_ascii=False, indent=2))
    for problem in problems:
        print(f"  VIOLATION: {problem}")
    return 0 if report["conclusion"] == "conforme" else 1


if __name__ == "__main__":
    raise SystemExit(main())
