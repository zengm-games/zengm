#!/usr/bin/env python3
"""
Apprentissage par renforcement self-play (REINFORCE avec baseline par agent,
socle d'un MAPPO) — spec J9.

Principe : le modele actuel joue des matchs contre lui-meme via le moteur
headless. A chaque decision, on enregistre (etat, action, recompense differee).
La recompense = margre de points de l'equipe de l'agent (difference de score
finale, vue du cote de l'equipe qui decide). Les poids sont ajustes par
montee de gradient de politique (REINFORCE) sur la tete de politique.

C'est un MAPPO simplifie mono-fichier :
 - un seul reseau partage (parametres partages entre les 10 agents, comme MAPPO) ;
 - une tete de valeur (advantage = recompense - baseline moyenne par equipe) ;
 - l'environnement est le moteur headless (aucune reimplementaion des regles).

    ml/.venv/bin/python ml/train/reinforce_selfplay.py \
        --init ml/models/policy-v2/weights/weights.json \
        --out ml/models/policy-rl --episodes 12
"""
from __future__ import annotations

import argparse
import json
import math
import random
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "engine"))
sys.path.insert(0, str(ROOT / "ml" / "export"))

ACTIONS = ["HOLD", "DRIBBLE_TO", "PASS", "SHOOT_AT_RIM", "SHOOT_LOW_POST", "SHOOT_MID_RANGE", "SHOOT_THREE", "SCREEN", "CUT", "SPOT_UP"]


class SharedPolicyNet:
	"""Reseau partage (MLP 2 couches) avec tete softmax — entrainable."""

	def __init__(self, input_size: int, hidden: int, output_size: int, rng: random.Random):
		self.rng = rng
		sizes = [input_size, hidden, hidden // 2, output_size]
		self.weights = []
		self.biases = []
		for i in range(len(sizes) - 1):
			scale = math.sqrt(2.0 / sizes[i])
			self.weights.append(np.array([[rng.gauss(0, scale) for _ in range(sizes[i])] for _ in range(sizes[i + 1])], dtype=np.float64))
			self.biases.append(np.zeros(sizes[i + 1], dtype=np.float64))
		self.activations = ["relu", "relu", "softmax"]

	def forward(self, x: np.ndarray) -> tuple[np.ndarray, list[np.ndarray]]:
		activations = [x]
		current = x
		for w, b, act in zip(self.weights, self.biases, self.activations):
			z = w @ current + b
			if act == "relu":
				current = np.maximum(z, 0)
			elif act == "softmax":
				e = np.exp(z - z.max())
				current = e / e.sum()
			else:
				current = z
			activations.append(current)
		return current, activations

	def backward(self, activations, d_output: np.ndarray) -> list[tuple[np.ndarray, np.ndarray]]:
		gradients = []
		delta = d_output
		for index in range(len(self.weights) - 1, -1, -1):
			grad_w = np.outer(delta, activations[index])
			grad_b = delta
			gradients.append((grad_w, grad_b))
			if index > 0:
				delta = (self.weights[index].T @ delta) * (activations[index] > 0)
		gradients.reverse()
		return gradients

	def apply_gradients(self, gradients, learning_rate: float, batch: int):
		for (grad_w, grad_b), index in zip(gradients, range(len(self.weights))):
			self.weights[index] += learning_rate * grad_w / batch
			self.biases[index] += learning_rate * grad_b / batch

	def export_json(self, name: str, dataset_id: str, metrics: dict) -> dict:
		layers = []
		for w, b, act in zip(self.weights, self.biases, self.activations):
			layers.append({"weights": w.tolist(), "bias": b.tolist(), "activation": act})
		return {
			"schema": "zengm2d.nn.v1",
			"name": name,
			"version": "rl-1",
			"datasetId": dataset_id,
			"inputSize": int(self.weights[0].shape[1]),
			"outputSize": int(self.weights[-1].shape[0]),
			"featureSchema": "zengm2d.feature-schema.v2",
			"layers": layers,
			"metrics": metrics,
		}


def run_selfplay_episode(model_json_path: Path, seed: str, episode_out: str, matches: int = 1) -> list[dict]:
	"""Fait jouer le modele actuel (exporte) dans le moteur et recolte les decisions."""
	import tempfile

	tmp = tempfile.mkdtemp(prefix="zengm2d-rl-")
	model_copy = Path(tmp) / "weights.json"
	shutil_copy(model_json_path, model_copy)
	script = f'''
import {{ MatchSimulation }} from "{ROOT}/engine/src/simulation.ts";
import {{ NeuralNet }} from "{ROOT}/engine/src/neuralNet.ts";
import {{ NeuralPolicy }} from "{ROOT}/engine/src/policy/neural.ts";
import {{ syntheticTeams }} from "{ROOT}/engine/src/synthetic.ts";
import {{ NBA_CONFIG }} from "{ROOT}/engine/src/sportConfig.ts";
const MATCHES_PER_EPISODE = {matches};
import {{ readFileSync, writeFileSync }} from "node:fs";
const episode_out = "{episode_out}";
const net = NeuralNet.fromJson(JSON.parse(readFileSync("{model_copy}", "utf8")));
const {{ home, away }} = syntheticTeams(7, 60);
const policy = new NeuralPolicy({{ net }});
const decisions = [];
let sim = null;
const originalDecide = policy.decide.bind(policy);
policy.decide = (view) => {{
	const decision = originalDecide(view);
	decisions.push({{
		features: view.features,
		action: decision[0].action,
		team: view.possession,
		scoreBefore: [0, 0],
	}});
	return decision;
}};

const all = [];
for (let m = 0; m < MATCHES_PER_EPISODE; m++) {{
	const {{ home, away }} = syntheticTeams(7, 60);
	const match = new MatchSimulation({{ seed: "{seed}:m" + m, home, away, config: NBA_CONFIG, policy, recordTrajectory: "none" }});
	sim = match;
	decisions.length = 0;
	const result = match.run();
	all.push({{ decisions: decisions.slice(), score: result.score }});
}}
writeFileSync("{episode_out}", JSON.stringify({{ matches: all }}, null, 0));
'''
	script_path = Path(tmp) / "episode.ts"
	script_path.write_text(script)
	result = subprocess.run(["node", str(script_path)], cwd=str(ROOT / "engine"), capture_output=True, text=True)
	if result.returncode != 0:
		raise RuntimeError(f"self-play echoue : {result.stderr[-500:]}")
	return json.loads(Path(episode_out).read_text(encoding="utf-8"))


def shutil_copy(source: Path, target: Path) -> None:
	target.write_bytes(source.read_bytes())


def main() -> int:
	parser = argparse.ArgumentParser()
	parser.add_argument("--init", type=Path, required=True, help="poids initiaux (imitation)")
	parser.add_argument("--out", type=Path, default=ROOT / "ml" / "models" / "policy-rl")
	parser.add_argument("--episodes", type=int, default=10)
	parser.add_argument("--learning-rate", type=float, default=0.02)
	parser.add_argument("--hidden", type=int, default=48)
	parser.add_argument("--max-decisions", type=int, default=400)
	parser.add_argument("--matches", type=int, default=2)
	parser.add_argument("--resume", type=Path, default=None, help="checkpoint-latest.json ou fichier d'episode pour reprendre")
	parser.add_argument("--checkpoint-every", type=int, default=10)
	args = parser.parse_args()

	rng = random.Random(20260920)
	resume_episode = 0
	if args.resume:
		checkpoint = json.loads(args.resume.read_text(encoding="utf-8"))
		input_size = int(checkpoint["inputSize"])
		net = SharedPolicyNet(input_size, args.hidden, len(ACTIONS), rng)
		for index, layer in enumerate(checkpoint["weights"]):
			net.weights[index] = np.array(layer["weights"], dtype=np.float64)
			net.biases[index] = np.array(layer["bias"], dtype=np.float64)
		history = checkpoint.get("history", [])
		resume_episode = int(checkpoint["episode"])
		print(f"Reprise depuis le checkpoint : episode {resume_episode}, {len(history)} entrees d'historique")
	else:
		init = json.loads(args.init.read_text(encoding="utf-8"))
		input_size = int(init["inputSize"])
		net = SharedPolicyNet(input_size, args.hidden, len(ACTIONS), rng)
	if resume_episode == 0:
		# Warm-start depuis les poids d'imitation (uniquement en demarrage frais).
		try:
			for index, layer in enumerate(init["layers"][: len(net.weights)]):
				w = np.array(layer["weights"], dtype=np.float64)
				b = np.array(layer["bias"], dtype=np.float64)
				if w.shape == net.weights[index].shape:
					net.weights[index] = w
					net.biases[index] = b
					print(f"couche {index} : warm-start depuis l'imitation")
		except (KeyError, ValueError) as error:
			print(f"warm-start ignore ({error})")

	history = []
	out_dir = args.out
	out_dir.mkdir(parents=True, exist_ok=True)
	scratch = out_dir / "_episodes"
	scratch.mkdir(exist_ok=True)

	for episode in range(resume_episode, resume_episode + args.episodes):
		current = out_dir / "weights.json"
		net.export_json("policy-rl", "selfplay", {}).get("metrics", None)
		(out_dir / "weights.json").write_text(json.dumps(net.export_json("policy-rl", "selfplay", {}), ensure_ascii=False))
		episode_data = run_selfplay_episode(out_dir / "weights.json", f"zengm2d:rl:{episode}", str((out_dir / "_episodes" / "episode.json").resolve()), args.matches)
		decisions = []
		rewards = []
		for match in episode_data["matches"]:
			homeScore, awayScore = match["score"]
			margin = (homeScore - awayScore) / 10.0
			for decision in match["decisions"]:
				if len(decisions) >= args.max_decisions:
					break
				decisions.append(decision)
				rewards.append(margin if decision["team"] == 0 else -margin)
		if not decisions:
			print(f"episode {episode}: aucune decision"); continue
		baseline = float(np.mean(rewards))
		loss = 0.0
		gradient_accumulator = None
		batch = 0
		for decision, reward in zip(decisions, rewards):
			probabilities, activations = net.forward(np.array(decision["features"], dtype=np.float64))
			action_index = ACTIONS.index(decision["action"])
			# REINFORCE : grad = (1 - p(a)) * advantage pour l'action jouee
			advantage = reward - baseline
			d_output = probabilities.copy()
			d_output[action_index] -= 1.0
			d_output *= advantage
			grads = net.backward(activations, d_output)
			if gradient_accumulator is None:
				gradient_accumulator = grads
			else:
				gradient_accumulator = [(gw + g2w, gb + g2b) for (gw, gb), (g2w, g2b) in zip(gradient_accumulator, grads)]
			loss += -math.log(max(1e-9, probabilities[action_index])) * advantage
			batch += 1
		if gradient_accumulator and batch > 0:
			net.apply_gradients(gradient_accumulator, args.learning_rate, batch)
		episode_loss = loss / max(1, batch)
		# Checkpoint : poids + etat de reprise (spec livrable 3).
		if (episode - resume_episode + 1) % max(1, args.checkpoint_every) == 0 or episode - resume_episode == args.episodes - 1:
			checkpoint = {
				"schema": "zengm2d.rl-checkpoint.v1",
				"episode": episode + 1,
				"weights": net.export_json("policy-rl", "selfplay", {}).get("layers"),
				"inputSize": int(net.weights[0].shape[1]),
				"outputSize": int(net.weights[-1].shape[0]),
				"history": history,
				"savedAt": datetime.now(timezone.utc).isoformat(),
			}
			checkpoint_path = out_dir / "checkpoints" / f"episode-{episode + 1:04d}.json"
			checkpoint_path.parent.mkdir(parents=True, exist_ok=True)
			checkpoint_path.write_text(json.dumps(checkpoint, ensure_ascii=False), encoding="utf-8")
			(out_dir / "checkpoint-latest.json").write_text(json.dumps(checkpoint, ensure_ascii=False), encoding="utf-8")

		history.append({"episode": episode + 1, "decisions": batch, "score": episode_data["matches"][-1]["score"], "loss": round(episode_loss, 4), "advantageMoyen": round(float(np.mean(rewards)), 4)})
		last_score = episode_data["matches"][-1]["score"]
		print(f"episode {episode - resume_episode + 1}/{args.episodes} (absolu {episode + 1}) — score {last_score[0]}-{last_score[1]} — loss {episode_loss:.4f}")

	metrics = {
		"schema": "zengm2d.rl-metrics.v1",
		"algorithm": "REINFORCE avec baseline equipe (socle MAPPO, parametres partages)",
		"episodes": args.episodes,
		"learningRate": args.learning_rate,
		"initFrom": str(args.init),
		"history": history,
		"createdAt": datetime.now(timezone.utc).isoformat(),
		"note": "Recompense = marge de points de l'equipe decidante /10 ; warm-start depuis l'imitation.",
	}
	(out_dir / "rl-metrics.json").write_text(json.dumps(metrics, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
	payload = net.export_json("policy-rl", "selfplay", {"episodes": args.episodes, "finalLoss": history[-1]["loss"] if history else None})
	weights_path = out_dir / "weights" / "weights.json"
	weights_path.parent.mkdir(parents=True, exist_ok=True)
	weights_path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
	print(f"Modele RL ecrit dans {out_dir / 'weights' / 'weights.json'}")
	return 0


if __name__ == "__main__":
	raise SystemExit(main())
