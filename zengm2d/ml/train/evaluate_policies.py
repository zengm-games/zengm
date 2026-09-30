#!/usr/bin/env python3
"""
Evaluation head-to-head reelle de deux politiques (spec J10).

Ancienne methode (remplacee) : la meme graine etait jouee deux fois, chaque
politique decidant pour les DEUX equipes, puis les scores "a domicile" etaient
compares — cela mesurait l'efficacite offensive globale sous chaque politique,
pas un affrontement. Le moteur accepte desormais une politique par camp
(`MatchOptions.policyHome/policyAway`) : chaque graine est jouee en miroir
(modele a domicile, puis a l'exterieur, meme seed), donc l'avantage du terrain
et l'asymetrie des rosters s'annulent.

    ml/.venv/bin/python ml/train/evaluate_policies.py \
        --model ml/models/policy-v4/weights/weights.json \
        --games 30 --label "policy-v4 vs heuristique"

`--model`/`--opponent` omis = heuristique.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def _uncertainty(results: list[dict]) -> dict:
    """Incertitude REELLE d'un win rate : elle se compte par graine, pas par confrontation.

    Chaque graine est jouee deux fois (le modele est home puis away). Les deux
    volets ne sont pas independants -- c'est le meme cinq, le meme tirage de
    rosters et presque le meme decor -- donc l'unite statistique est la graine.
    Annoncer l'erreur type sur les confrontations la divise artificiellement par
    racine de 2 et fait voir du signal ou il n'y en a pas.
    """
    by_seed: dict[str, list[int]] = {}
    margins: dict[str, list[float]] = {}
    for row in results:
        by_seed.setdefault(row["seed"], []).append(1 if row["margin"] > 0 else 0)
        margins.setdefault(row["seed"], []).append(row["margin"])

    fractions = [sum(v) / len(v) for v in by_seed.values()]
    seeds_means = [sum(v) / len(v) for v in margins.values()]
    n = len(fractions)
    if n < 2:
        return {"seeds": n, "winRateSe": None, "winRateCi95": None, "marginSe": None}

    def se(values: list[float]) -> float:
        mean = sum(values) / len(values)
        variance = sum((v - mean) ** 2 for v in values) / (len(values) - 1)
        return math.sqrt(variance / len(values))

    win_se = round(se(fractions), 4)
    point = sum(fractions) / n
    return {
        "seeds": n,
        "winRateSe": win_se,
        # L'intervalle est calcule avec la valeur ARRONDIE publiee ici, pour
        # qu'un lecteur puisse le recalcule a partir du rapport seul.
        "winRateCi95": [round(point - 1.96 * win_se, 4), round(point + 1.96 * win_se, 4)],
        "marginSe": round(se(seeds_means), 2),
    }


def head_to_head(
	model: Path | None,
	opponent: Path | None,
	games: int,
	seed_base: int,
	label: str,
	out: Path,
	workers: int | None = None,
) -> dict:
    """Matchs miroirs : pour chaque graine, le modele est home puis away.

    Retourne un rapport {wins, margins, fallbacks}. Le win rate est calcule sur
    2 * games confrontations.

    Le travail est reparti sur `workers` processus Node : les graines sont
    independantes (rosters derives d'une chaine fixe,_match_ ne depend pas de ses
    voisins), donc un decoupage different ne change aucune confrontation — verifie
    en comparant serial et parallele sur les memes graines.
    """
    model_js = f'"{model.resolve()}"' if model else "null"
    opponent_js = f'"{opponent.resolve()}"' if opponent else "null"
    workers = max(1, min(workers or os.cpu_count() or 1, games))
    shard_size = -(-games // workers)
    shards = [(g0, min(g0 + shard_size, games)) for g0 in range(0, games, shard_size)]

    def shard_script(g0: int, g1: int, part: Path) -> str:
        return f'''
import {{ MatchSimulation }} from "{ROOT}/engine/src/simulation.ts";
import {{ NeuralNet }} from "{ROOT}/engine/src/neuralNet.ts";
import {{ NeuralPolicy }} from "{ROOT}/engine/src/policy/neural.ts";
import {{ HeuristicPolicy }} from "{ROOT}/engine/src/policy/heuristic.ts";
import {{ syntheticTeams }} from "{ROOT}/engine/src/synthetic.ts";
import {{ NBA_CONFIG }} from "{ROOT}/engine/src/sportConfig.ts";
import {{ readFileSync, writeFileSync }} from "node:fs";
const load = (path) => {{
	if (path === null) {{
		return new HeuristicPolicy();
	}}
	const json = JSON.parse(readFileSync(path, "utf8"));
	return new NeuralPolicy({{ net: NeuralNet.fromJson(json), version: json.version ?? "?" }});
}};
const results = [];
for (let g = {g0}; g < {g1}; g++) {{
	const {{ home, away }} = syntheticTeams(7, 60);
	const seed = "zengm2d:h2h:{seed_base}:" + g;
	for (const swap of [0, 1]) {{
		const modelPolicy = load({model_js});
		const opponentPolicy = load({opponent_js});
		const policyHome = swap === 0 ? modelPolicy : opponentPolicy;
		const policyAway = swap === 0 ? opponentPolicy : modelPolicy;
		const sim = new MatchSimulation({{ seed, home, away, config: NBA_CONFIG, policyHome, policyAway, recordTrajectory: "none", modelVersion: "h2h" }});
		const result = sim.run();
		const modelScore = swap === 0 ? result.score[0] : result.score[1];
		const opponentScore = swap === 0 ? result.score[1] : result.score[0];
		results.push({{ seed, swap, modelScore, opponentScore, margin: modelScore - opponentScore,
			fallbacks: result.policyFallbacks, policyId: result.policyId }});
	}}
}}
writeFileSync("{part.resolve()}", JSON.stringify(results, null, 0));
'''

    scripts: list[Path] = []
    parts: list[Path] = []
    logs: list[Path] = []
    procs: list[subprocess.Popen] = []
    try:
        for index, (g0, g1) in enumerate(shards):
            part = out.parent / f"{out.stem}.part{index}.json"
            log = out.parent / f"{out.stem}.part{index}.log"
            script_path = ROOT / "ml" / f"_h2h_{index}.ts"
            script_path.write_text(shard_script(g0, g1, part))
            scripts.append(script_path)
            parts.append(part)
            logs.append(log)
            with log.open("w", encoding="utf-8") as log_file:
                procs.append(
                    subprocess.Popen(
                        ["node", str(script_path)],
                        cwd=str(ROOT / "engine"),
                        stdout=log_file,
                        stderr=log_file,
                        text=True,
                    )
                )

        for index, proc in enumerate(procs):
            proc.wait()
            if proc.returncode != 0:
                raise RuntimeError(f"evaluation echouee (shard {index}) : {logs[index].read_text()[-600:]}")

        results = []
        for part in parts:
            results.extend(json.loads(Path(part).read_text(encoding="utf-8")))
    finally:
        for path in scripts + logs:
            path.unlink(missing_ok=True)

    out.write_text(json.dumps(results, ensure_ascii=False), encoding="utf-8")
    for part in parts:
        part.unlink(missing_ok=True)

    wins = sum(1 for r in results if r["margin"] > 0)
    losses = sum(1 for r in results if r["margin"] < 0)
    draws = len(results) - wins - losses
    avg_margin = round(sum(r["margin"] for r in results) / len(results), 2)
    uncertainty = _uncertainty(results)
    report = {
        # v3 : incertitude par graine (winRateSe / intervalle), en plus du point.
        "schema": "zengm2d.policy-eval.v3",
        "label": label,
        "games": games,
        "workers": workers,
        "confrontations": len(results),
        "model": str(model or "heuristic-v1"),
        "opponent": str(opponent or "heuristic-v1"),
        "wins": {"model": wins, "opponent": losses, "draws": draws},
        "winRate": round(wins / len(results), 4),
        "avgMargin": avg_margin,
        **uncertainty,
        "fallbacks": sum(r["fallbacks"] for r in results),
        "note": "miroir : chaque graine est jouee des deux cotes (avantage du terrain annule)",
        "createdAt": datetime.now(timezone.utc).isoformat(),
    }
    Path(out).with_suffix(".report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description="Head-to-head miroir entre politiques zengm2d")
    parser.add_argument("--model", type=Path, default=None, help="poids du modele evalue (omis = heuristique)")
    parser.add_argument("--opponent", type=Path, default=None, help="poids de l'adversaire (omis = heuristique)")
    parser.add_argument("--games", type=int, default=30)
    parser.add_argument("--seed-base", type=int, default=5000)
    parser.add_argument("--label", default="evaluation")
    parser.add_argument("--out", type=Path, default=None)
    parser.add_argument("--workers", type=int, default=None, help="processus Node paralleles (defaut: nb de coeurs)")
    args = parser.parse_args()

    out = args.out or (ROOT / "ml" / "models" / "eval-results.json")
    report = head_to_head(args.model, args.opponent, args.games, args.seed_base, args.label, out, workers=args.workers)
    print(json.dumps(report, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
