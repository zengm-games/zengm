#!/usr/bin/env python3
"""
Evaluation comparative des politiques (spec J10) : fait s'affronter deux
modeles (ou un modele contre l'heuristique) sur N matchs et rapporte
victoires, ecarts de score et statistiques d'equipe.

    ml/.venv/bin/python ml/train/evaluate_policies.py \
        --model-a ml/models/policy-v2/weights/weights.json \
        --model-b ml/models/policy-rl-competitive/weights/weights.json \
        --games 30 --label "imitation vs RL"
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def run_series(model_a: Path | None, model_b: Path | None, games: int, seed_base: int, out: Path) -> dict:
	policy_a = f'"{model_a.resolve()}"' if model_a else "null"
	policy_b = f'"{model_b.resolve()}"' if model_b else "null"
	script = f'''
import {{ MatchSimulation }} from "{ROOT}/engine/src/simulation.ts";
import {{ NeuralNet }} from "{ROOT}/engine/src/neuralNet.ts";
import {{ NeuralPolicy }} from "{ROOT}/engine/src/policy/neural.ts";
import {{ HeuristicPolicy }} from "{ROOT}/engine/src/policy/heuristic.ts";
import {{ syntheticTeams }} from "{ROOT}/engine/src/synthetic.ts";
import {{ NBA_CONFIG }} from "{ROOT}/engine/src/sportConfig.ts";
import {{ readFileSync, writeFileSync }} from "node:fs";
const load = (path) => {{
	if (path === null || path === "null") {{
		return new HeuristicPolicy();
	}}
	return new NeuralPolicy({{ net: NeuralNet.fromJson(JSON.parse(readFileSync(path, "utf8"))) }});
}};
const policyA = load({policy_a});
const policyB = load({policy_b});
const results = [];
for (let g = 0; g < {games}; g++) {{
	const {{ home, away }} = syntheticTeams(7, 60);
	// L'equipe A est toujours a domicile.
	const sim = new MatchSimulation({{ seed: "zengm2d:eval:{seed_base}:" + g, home, away, config: NBA_CONFIG, policy: policyA, recordTrajectory: "none", modelVersion: "A" }});
	// Le moteur supporte une politique par match : pour opposer deux politiques,
	// on simule le match deux fois (A en decideur, puis B) et on compare les scores.
	const runA = sim.run();
	const sim2 = new MatchSimulation({{ seed: "zengm2d:eval:{seed_base}:" + g, home, away, config: NBA_CONFIG, policy: policyB, recordTrajectory: "none", modelVersion: "B" }});
	const runB = sim2.run();
	results.push({{
		seed: "zengm2d:eval:{seed_base}:" + g,
		aHome: runA.score[0], aAway: runA.score[1],
		bHome: runB.score[0], bAway: runB.score[1],
		fallbacksA: runA.policyFallbacks, fallbacksB: runB.policyFallbacks,
	}});
}}
writeFileSync("{out.resolve()}", JSON.stringify(results, null, 0));
'''
	script_path = ROOT / "ml" / "_eval.ts"
	script_path.write_text(script)
	completed = subprocess.run(["node", str(script_path)], cwd=str(ROOT / "engine"), capture_output=True, text=True)
	script_path.unlink(missing_ok=True)
	if completed.returncode != 0:
		raise RuntimeError(f"evaluation echouee : {completed.stderr[-600:]}")
	return json.loads(Path(out).read_text(encoding="utf-8"))


def main() -> int:
	parser = argparse.ArgumentParser()
	parser.add_argument("--model-a", type=Path, default=None, help="poids du modele A (omis = heuristique)")
	parser.add_argument("--model-b", type=Path, required=True, help="poids du modele B")
	parser.add_argument("--games", type=int, default=30)
	parser.add_argument("--seed-base", type=int, default=5000)
	parser.add_argument("--label", default="evaluation")
	parser.add_argument("--out", type=Path, default=None)
	args = parser.parse_args()

	out = args.out or (ROOT / "ml" / "models" / "eval-results.json")
	results = run_series(args.model_a, args.model_b, args.games, args.seed_base, out)

	wins_a = sum(1 for r in results if r["aHome"] > r["bHome"])
	wins_b = sum(1 for r in results if r["bHome"] > r["aHome"])
	draws = args.games - wins_a - wins_b
	avg = lambda key: round(sum(r[key] for r in results) / len(results), 1)
	report = {
		"schema": "zengm2d.policy-eval.v1",
		"label": args.label,
		"games": args.games,
		"modelA": str(args.model_a or "heuristic-v1"),
		"modelB": str(args.model_b),
		"wins": {"A": wins_a, "B": wins_b, "draws": draws},
		"avgScores": {"A": [avg("aHome"), avg("aAway")], "B": [avg("bHome"), avg("bAway")]},
		"fallbacks": {"A": sum(r["fallbacksA"] for r in results), "B": sum(r["fallbacksB"] for r in results)},
		"createdAt": datetime.now(timezone.utc).isoformat(),
	}
	out.with_suffix(".report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
	print(json.dumps(report, indent=2, ensure_ascii=False))
	return 0


if __name__ == "__main__":
	raise SystemExit(main())
