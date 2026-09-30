#!/usr/bin/env python3
"""
RL a recompense dense contre l'heuristique gelee (spec J9, version acteur-critique).

Pourquoi cette version remplace le socle REINFORCE initial :
 1. recompense TERMINALE (marge en fin de match) sur ~12 000 points de decision
    par match : le rapport signal/bruit rendait l'apprentissage impossible
    (6 episodes joues, aucun gain mesuré). La recompense est maintenant
    POSSESSIONNELLE : points marques par l'equipe decidante pendant la
    possession, moins la valeur attendue V(s) — le credit est ~60x plus dense ;
 2. le gradient du socle etait SIGNE A L'ENVERS (montee de (p-onehot)*A au lieu
    de descente du cout -A*log p : une decision gagnante voyait sa probabilite
    reduite). Corrige et couvert par un test de direction sur donnees jouets ;
 3. le moteur accepte une politique par camp : l'apprenant (exploration eps)
    affronte l'heuristique gelee, chaque graine est jouee en MIROIR — la marge
    propre a chaque graine s'annule dans l'evaluation ;
 4. la tete de valeur T2 (deja entrainee en imitation) sert de critic initial.

Algorithme : acteur-critique a clipping PPO (ratio tronque, arret sur KL
approchee), MLP partage niatch par batch numpy — aucune dependance TF.

    ml/.venv/bin/python ml/train/reinforce_selfplay.py \
        --init ml/models/policy-v4/weights/weights.json \
        --init-value ml/models/policy-v4/weights/value-weights.json \
        --episodes 40 --games-per-episode 6 --eval-every 10
"""
from __future__ import annotations

import argparse
import json
import math
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "ml"))
sys.path.insert(0, str(ROOT / "ml" / "train"))

import engine_meta  # noqa: E402
import evaluate_policies  # noqa: E402


class BatchedNet:
    """MLP relu/softmax ou relu/linear, retropropagation vectorisee (numpy)."""

    def __init__(self, sizes: list[int], output: str, seed: int):
        rng = np.random.default_rng(seed)
        self.weights = [
            (rng.standard_normal((sizes[i + 1], sizes[i])) * math.sqrt(2.0 / sizes[i])).astype(np.float64)
            for i in range(len(sizes) - 1)
        ]
        self.biases = [np.zeros(sizes[i + 1], dtype=np.float64) for i in range(len(sizes) - 1)]
        self.output = output

    @classmethod
    def from_json(cls, payload: dict, output: str | None = None) -> "BatchedNet":
        layers = payload["layers"]
        sizes = [layers[0]["weights"][0].__len__()] + [len(layer["bias"]) for layer in layers]
        net = cls(sizes, output or ("softmax" if layers[-1]["activation"] == "softmax" else "linear"), 0)
        for index, layer in enumerate(layers):
            net.weights[index] = np.asarray(layer["weights"], dtype=np.float64)
            net.biases[index] = np.asarray(layer["bias"], dtype=np.float64)
        return net

    def forward(self, x: np.ndarray) -> tuple[np.ndarray, list[np.ndarray]]:
        activations = [x]
        current = x
        for w, b in zip(self.weights[:-1], self.biases[:-1]):
            current = np.maximum(0.0, current @ w.T + b)
            activations.append(current)
        z = current @ self.weights[-1].T + self.biases[-1]
        if self.output == "softmax":
            z = z - z.max(axis=1, keepdims=True)
            exp = np.exp(z)
            current = exp / exp.sum(axis=1, keepdims=True)
        else:
            current = z
        activations.append(current)
        return current, activations

    def backward_step(
        self, activations: list[np.ndarray], d_output: np.ndarray, learning_rate: float
    ) -> None:
        """Descente de gradient : `d_output = dLoss/d(derniere sortie)`."""
        delta = d_output
        for index in range(len(self.weights) - 1, -1, -1):
            a_prev = activations[index]
            grad_w = delta.T @ a_prev / len(a_prev)
            grad_b = delta.mean(axis=0)
            if index > 0:
                delta = (delta @ self.weights[index]) * (activations[index] > 0)
            self.weights[index] -= learning_rate * grad_w
            self.biases[index] -= learning_rate * grad_b

    def to_json(self, name: str, dataset_id: str, metrics: dict, version: str) -> dict:
        layers = []
        for i, (w, b) in enumerate(zip(self.weights, self.biases)):
            activation = "relu" if i < len(self.weights) - 1 else self.output
            layers.append({"weights": w.tolist(), "bias": b.tolist(), "activation": activation})
        return {
            "schema": "zengm2d.nn.v1",
            "name": name,
            "version": version,
            "datasetId": dataset_id,
            "inputSize": int(self.weights[0].shape[1]),
            "outputSize": int(self.weights[-1].shape[0]),
            "featureSchema": engine_meta.feature_schema(),
            "layers": layers,
            "metrics": metrics,
        }


def run_rollout(weights: Path, games: int, seed_base: int, out: Path, epsilon: float, temperature: float) -> None:
    """Rollout de l'apprenant (exploration) contre l'heuristique gelee, miroir."""
    # Chemins absolus : le sous-processus node tourne avec cwd=engine/.
    command = [
        "node",
        str(ROOT / "engine" / "cli.ts"),
        "generate-dataset",
        "--games", str(games),
        "--seed-base", str(seed_base),
        "--stride", "1",
        "--out", str(out.resolve()),
        "--rollout-policy", "neural",
        "--weights", str(weights.resolve()),
        "--label", "none",
        "--keep-all",
        "--learn-side", "home",
        "--mirror",
        "--explore-epsilon", str(epsilon),
        "--explore-temperature", str(temperature),
    ]
    completed = subprocess.run(command, cwd=str(ROOT / "engine"), capture_output=True, text=True)
    if completed.returncode != 0:
        raise RuntimeError(f"rollout echoue : {completed.stderr[-800:]}")


def load_samples(path: Path, margin_weight: float) -> dict[str, np.ndarray]:
    features: list[list[float]] = []
    masks: list[list[int]] = []
    actions: list[int] = []
    rewards: list[float] = []
    last_of_game: dict[tuple, int] = {}
    rows: list[dict] = []
    with path.open(encoding="utf-8") as handle:
        for line in handle:
            if line.strip():
                rows.append(json.loads(line))
    for index, row in enumerate(rows):
        key = (row["gameIndex"], row.get("variant", 0), row["possession"])
        last_of_game[key] = index
    for index, row in enumerate(rows):
        features.append(row["features"])
        masks.append(row["mask"])
        actions.append(int(row["takenIndex"]))
        reward = float(row.get("possessionPoints", 0.0))
        key = (row["gameIndex"], row.get("variant", 0), row["possession"])
        if margin_weight > 0 and last_of_game.get(key) == index:
            reward += margin_weight * float(row.get("margin", 0.0))
        rewards.append(reward)
    return {
        "x": np.asarray(features, dtype=np.float64),
        "mask": np.asarray(masks, dtype=np.int64),
        "a": np.asarray(actions, dtype=np.int64),
        "r": np.asarray(rewards, dtype=np.float64),
    }


def masked_probs(probs: np.ndarray, masks: np.ndarray) -> np.ndarray:
    masked = probs * masks
    total = masked.sum(axis=1, keepdims=True)
    return masked / np.maximum(total, 1e-9)


def main() -> int:
    parser = argparse.ArgumentParser(description="RL dense acteur-critique (PPO-lite) pour zengm2d")
    parser.add_argument("--init", type=Path, required=True, help="poids d'imitation (depart)")
    parser.add_argument("--init-value", type=Path, default=None, help="poids du critic initial (T2)")
    parser.add_argument("--out", type=Path, default=ROOT / "ml" / "models" / "policy-rl")
    parser.add_argument("--episodes", type=int, default=40)
    parser.add_argument("--games-per-episode", type=int, default=6)
    parser.add_argument("--learning-rate", type=float, default=3e-4)
    parser.add_argument("--value-learning-rate", type=float, default=1e-3)
    parser.add_argument("--epsilon", type=float, default=0.05, help="exploration uniforme par decision")
    parser.add_argument("--temperature", type=float, default=1.0)
    parser.add_argument("--clip", type=float, default=0.2)
    parser.add_argument("--kl-target", type=float, default=0.02)
    parser.add_argument("--inner-epochs", type=int, default=3)
    parser.add_argument("--margin-weight", type=float, default=0.25)
    parser.add_argument("--eval-every", type=int, default=10)
    parser.add_argument("--eval-games", type=int, default=10)
    parser.add_argument("--resume", type=Path, default=None)
    parser.add_argument("--checkpoint-every", type=int, default=5)
    args = parser.parse_args()

    feature_count = engine_meta.feature_count()
    action_count = engine_meta.action_count()
    init = json.loads(args.init.read_text(encoding="utf-8"))
    policy = BatchedNet.from_json(init, output="softmax")
    if args.init_value and args.init_value.exists():
        value = BatchedNet.from_json(json.loads(args.init_value.read_text(encoding="utf-8")), output="linear")
    else:
        value = BatchedNet([feature_count, 96, 48, 1], output="linear", seed=20260920)

    history: list[dict] = []
    work = args.out / "_work"
    work.mkdir(parents=True, exist_ok=True)
    best_win_rate = -1.0

    resume_episode = 0
    if args.resume:
        checkpoint = json.loads(args.resume.read_text(encoding="utf-8"))
        resume_episode = int(checkpoint["episode"])
        policy = BatchedNet.from_json({"layers": checkpoint["weights"]}, output="softmax")
        history = checkpoint.get("history", [])
        best_win_rate = checkpoint.get("bestWinRate", -1.0)
        print(f"reprise : episode {resume_episode}, historique {len(history)}")

    for episode in range(resume_episode, resume_episode + args.episodes):
        current_weights = work / "policy-current.json"
        current_weights.write_text(
            json.dumps(
                policy.to_json("policy-rl", "dense-rl", {}, datetime.now(timezone.utc).strftime("%Y%m%d.%H%M")),
                ensure_ascii=False,
            ),
            encoding="utf-8",
        )
        rollout_path = work / f"episode-{episode:04d}.jsonl"
        run_rollout(current_weights, args.games_per_episode, 20000 + episode * 977, rollout_path, args.epsilon, args.temperature)
        data = load_samples(rollout_path, args.margin_weight)
        n = len(data["a"])
        if n == 0:
            print(f"episode {episode + 1}: aucun echantillon")
            continue

        # Baseline apprise : A = recompense - V(s), standardisee par episode.
        value_pred, _ = value.forward(data["x"])
        value_pred = value_pred[:, 0]
        advantages = data["r"] - value_pred
        std = advantages.std()
        if std > 1e-9:
            advantages = (advantages - advantages.mean()) / std
        else:
            advantages = advantages - advantages.mean()

        # Critic : MSE vers les recompenses de possession observees.
        for _ in range(2):
            pred, activations = value.forward(data["x"])
            d_out = 2.0 * (pred[:, 0] - data["r"])[:, None]
            value.backward_step(activations, d_out, args.value_learning_rate)

        # Politique : PPO-clip avec ratio a/prob d'origine (passee par les
        # poids d'episode, figes ci-dessous), arret sur KL approchee.
        probs_old, _ = policy.forward(data["x"])
        probs_old = masked_probs(probs_old, data["mask"])
        p_old = probs_old[np.arange(n), data["a"]]

        policy_loss = 0.0
        for _inner in range(args.inner_epochs):
            probs, activations = policy.forward(data["x"])
            probs_m = masked_probs(probs, data["mask"])
            p_new = np.maximum(probs_m[np.arange(n), data["a"]], 1e-9)
            ratio = p_new / np.maximum(p_old, 1e-9)
            clipped = np.clip(ratio, 1.0 - args.clip, 1.0 + args.clip)
            use_clipped = (ratio * advantages) > (clipped * advantages)
            weight = np.where(use_clipped, clipped, ratio) * advantages
            onehot = np.zeros_like(probs)
            onehot[np.arange(n), data["a"]] = 1.0
            d_out = -weight[:, None] * (onehot - probs) * data["mask"]
            policy.backward_step(activations, d_out, args.learning_rate)
            policy_loss = float(-(weight * np.log(p_new)).mean())
            approx_kl = float(np.mean(np.log(np.maximum(p_old, 1e-9)) - np.log(p_new)))
            if approx_kl > args.kl_target:
                break

        entry = {
            "episode": episode + 1,
            "samples": n,
            "meanPossessionPoints": round(float(data["r"].mean()), 4),
            "policyLoss": round(policy_loss, 5),
            "approxKl": round(approx_kl, 5),
        }

        if (episode + 1) % max(1, args.eval_every) == 0 or episode + 1 == resume_episode + args.episodes:
            report = evaluate_policies.head_to_head(
                model=current_weights, opponent=None, games=args.eval_games,
                seed_base=31000 + episode, label=f"rl-ep{episode + 1}",
                out=work / f"eval-{episode + 1}.json",
            )
            entry["winRateVsHeuristic"] = report["winRate"]
            entry["avgMargin"] = report["avgMargin"]
            best_win_rate = max(best_win_rate, report["winRate"])

            checkpoint = {
                "schema": "zengm2d.rl-checkpoint.v2",
                "episode": episode + 1,
                "weights": [layer for layer in policy.to_json("policy-rl", "dense-rl", {}, "ckpt")["layers"]],
                "inputSize": feature_count,
                "outputSize": action_count,
                "history": history + [entry],
                "bestWinRate": best_win_rate,
                "savedAt": datetime.now(timezone.utc).isoformat(),
            }
            ckpt_dir = args.out / "checkpoints"
            ckpt_dir.mkdir(parents=True, exist_ok=True)
            (ckpt_dir / f"episode-{episode + 1:04d}.json").write_text(json.dumps(checkpoint, ensure_ascii=False), encoding="utf-8")
            (args.out / "checkpoint-latest.json").write_text(json.dumps(checkpoint, ensure_ascii=False), encoding="utf-8")
        elif (episode + 1) % max(1, args.checkpoint_every) == 0:
            pass

        history.append(entry)
        print(
            f"episode {episode + 1}/{resume_episode + args.episodes} — echantillons {n} — "
            f"pts/poss {entry['meanPossessionPoints']} — loss {entry['policyLoss']}"
            + (f" — winRate {entry['winRateVsHeuristic']}" if "winRateVsHeuristic" in entry else "")
        )

    metrics = {
        "schema": "zengm2d.rl-metrics.v2",
        "algorithm": "acteur-critique PPO-clip, recompense possessionnelle, critic T2, adversaire heuristique gelee, miroir",
        "episodes": args.episodes,
        "learningRate": args.learning_rate,
        "initFrom": str(args.init),
        "history": history,
        "bestWinRateVsHeuristic": best_win_rate,
        "createdAt": datetime.now(timezone.utc).isoformat(),
    }
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "rl-metrics.json").write_text(json.dumps(metrics, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    weights_dir = args.out / "weights"
    weights_dir.mkdir(parents=True, exist_ok=True)
    final_payload = policy.to_json(
        "policy-rl", "dense-rl",
        {"episodes": args.episodes, "bestWinRateVsHeuristic": best_win_rate},
        datetime.now(timezone.utc).strftime("%Y%m%d.%H%M"),
    )
    (weights_dir / "weights.json").write_text(json.dumps(final_payload, ensure_ascii=False), encoding="utf-8")
    value_payload = value.to_json("policy-rl-value", "dense-rl", {}, final_payload["version"])
    (weights_dir / "value-weights.json").write_text(json.dumps(value_payload, ensure_ascii=False), encoding="utf-8")
    print(f"Modele RL ecrit dans {weights_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
