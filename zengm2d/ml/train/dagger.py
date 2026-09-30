#!/usr/bin/env python3
"""
Boucle DAgger (Dataset Aggregation) — corrige le covariate shift documente dans
`reports/calibration-mouvement.md` : le modele appris par imitation visite des
etats que l'heuristique ne genere jamais, ou ses etiquettes n'existent pas. A
chaque round, le modele COURANT conduit les matchs et l'heuristique etiquete
les etats visites ; les donnees sont AGGREGEES (jamais remplacees), puis le
modele est re-entraine sur l'union.

    ml/.venv/bin/python ml/train/dagger.py --rounds 2 --games-per-round 20 \
        --name policy-v4

Le round 0 est l'imitation pure (rollout heuristique) si le dataset de base
n'existe pas deja ; sinon il part du dataset indique par --base-dataset.

Chaque round est evalue en head-to-head miroir contre l'heuristique
(evaluate_policies.py) : l'historique est ecrit dans <out>/dagger-history.json
et un round qui degrade franchement le win rate n'est jamais installe -- c'est
le round precedent qui est conserve.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ML = ROOT / "ml"
sys.path.insert(0, str(ML))
sys.path.insert(0, str(ML / "train"))

import engine_meta  # noqa: E402
import evaluate_policies  # noqa: E402

PY = sys.executable
DATASETS = ML / "data" / "datasets"
RAW = ML / "data" / "raw"


def run(cmd: list[str], cwd: Path | None = None) -> None:
    print("$", " ".join(str(c) for c in cmd))
    completed = subprocess.run(cmd, cwd=cwd or ROOT, capture_output=True, text=True)
    sys.stdout.write(completed.stdout)
    if completed.returncode != 0:
        sys.stderr.write(completed.stderr)
        raise SystemExit(f"echec (code {completed.returncode})")


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def generate(dataset_id: str, games: int, seed_base: int, rollout: str, weights: Path | None) -> Path:
    """Un round de collecte : renvoie le chemin du dataset (train/val/test)."""
    command = [
        PY,
        str(ML / "data" / "generate_dataset.py"),
        "--games", str(games),
        "--seed-base", str(seed_base),
        "--dataset-id", dataset_id,
        "--rollout-policy", rollout,
        "--keep-raw",
    ]
    if weights:
        command += ["--weights", str(weights)]
    run(command)
    return DATASETS / dataset_id


def aggregate(round_dirs: list[Path], out_dir: Path, tag: str) -> Path:
    """Fusionne les echantillons de tous les rounds, sans fuite par match.

    La separation train/val/test se fait sur la CLE COMPOSEE (round, gameIndex) :
    une trajectoire d'un round donne n'apparait jamais dans deux jeux.
    """
    by_game: dict[str, list[str]] = {}
    for round_dir in round_dirs:
        for split in ("train", "val", "test"):
            path = round_dir / f"{split}.jsonl"
            if not path.exists():
                continue
            with path.open(encoding="utf-8") as handle:
                for line in handle:
                    if not line.strip():
                        continue
                    sample = json.loads(line)
                    key = f"{round_dir.name}:{sample['gameIndex']}:{sample.get('variant', 0)}"
                    by_game.setdefault(key, []).append(line.rstrip("\n"))
    games = sorted(by_game)
    if len(games) < 6:
        raise SystemExit("agregation : au moins 6 matchs distincts requis")
    n_train = int(round(len(games) * 0.7))
    n_val = int(round(len(games) * 0.15))
    splits = {"train": games[:n_train], "val": games[n_train : n_train + n_val], "test": games[n_train + n_val :]}

    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    counts: dict[str, dict[str, int]] = {}
    for name, keys in splits.items():
        count = 0
        with (out_dir / f"{name}.jsonl").open("w", encoding="utf-8") as out:
            for key in keys:
                for line in by_game[key]:
                    out.write(line + "\n")
                    count += 1
        counts[name] = {"samples": count, "games": len(keys)}

    manifest = {
        "schema": "zengm2d.dataset.v2",
        "datasetId": out_dir.name,
        "aggregatedFrom": [d.name for d in round_dirs],
        "seedBase": json.loads((round_dirs[0] / "manifest.json").read_text()).get("seedBase"),
        "engineVersion": json.loads((round_dirs[-1] / "manifest.json").read_text())["engineVersion"],
        "featureSchema": engine_meta.feature_schema(),
        "actions": engine_meta.action_count(),
        "featureCount": engine_meta.feature_count(),
        "games": len(games),
        "samples": sum(c["samples"] for c in counts.values()),
        "split": counts,
        "sha256": {name: sha256_file(out_dir / f"{name}.jsonl") for name in splits},
        "createdAt": datetime.now(timezone.utc).isoformat(),
        "leakage": "separation par cle composee (round, gameIndex, variant)",
    }
    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return out_dir


def train(dataset_dir: Path, name: str, epochs: int) -> Path:
    run([PY, str(ML / "train" / "train_policy.py"), "--dataset-dir", str(dataset_dir), "--name", name, "--epochs", str(epochs)])
    return ML / "models" / name / "weights" / "weights.json"


def evaluate(weights: Path, games: int, seed_base: int, label: str) -> dict:
    report = evaluate_policies.head_to_head(
        model=weights, opponent=None, games=games, seed_base=seed_base, label=label,
        out=ML / "models" / f"eval-{label}.json",
    )
    print(json.dumps(report["wins"], ensure_ascii=False))
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description="Boucle DAgger zengm2d")
    parser.add_argument("--base-dataset", default="basket-v4", help="dataset d'imitation initial (round 0 si absent)")
    parser.add_argument("--games-per-round", type=int, default=20)
    parser.add_argument("--seed-base", type=int, default=10000)
    parser.add_argument("--name", default="policy-v4")
    parser.add_argument("--rounds", type=int, default=2)
    parser.add_argument("--epochs", type=int, default=40)
    parser.add_argument("--eval-games", type=int, default=20)
    parser.add_argument("--install", action="store_true", help="installe le meilleur round dans ml/models/<name>")
    args = parser.parse_args()

    history: list[dict] = []
    round_dirs: list[Path] = []
    base_dir = DATASETS / args.base_dataset

    # Round 0 : dataset d'imitation (rollout heuristique) s'il n'existe pas.
    if not base_dir.exists():
        print(f"round 0 : generation du dataset d'imitation {args.base_dataset}")
        generate(args.base_dataset, args.games_per_round, args.seed_base, "heuristic", None)
    round_dirs.append(base_dir)

    current = ML / "models" / args.name / "weights" / "weights.json"
    if not current.exists():
        aggregated = aggregate(round_dirs, DATASETS / f"{args.base_dataset}-dag0", "dag0")
        current = train(aggregated, args.name, args.epochs)
        history.append({"round": 0, "weights": str(current)})

    best = current
    best_win_rate = -1.0
    for round_index in range(1, args.rounds + 1):
        print(f"\n=== DAgger round {round_index} : rollout avec {current} ===")
        round_id = f"{args.base_dataset}-dag{round_index}"
        round_dir = generate(round_id, args.games_per_round, args.seed_base + round_index * 1000, "neural", current)
        round_dirs.append(round_dir)
        aggregated = aggregate(round_dirs, DATASETS / f"{args.base_dataset}-agg{round_index}", f"agg{round_index}")
        candidate_name = f"{args.name}-dag{round_index}"
        candidate = train(aggregated, candidate_name, args.epochs)
        report = evaluate(candidate, args.eval_games, args.seed_base + 500, f"{candidate_name}")
        win_rate = report["wins"]["model"] / max(1, report["games"] * 2)
        history.append({"round": round_index, "weights": str(candidate), "winRateVsHeuristic": win_rate, "report": report})
        # Garde-feu : un round qui recule franchement ne remplace pas le precedent.
        if best_win_rate < 0 or win_rate >= best_win_rate - 0.05:
            best = candidate
            best_win_rate = max(best_win_rate, win_rate)
            current = candidate
        else:
            print(f"round {round_index} rejete (win rate {win_rate:.2f} < {best_win_rate:.2f} - 0.05)")
            current = best

    history_path = ML / "models" / f"{args.name}-dagger-history.json"
    history_path.write_text(json.dumps({"name": args.name, "rounds": history, "best": str(best), "createdAt": datetime.now(timezone.utc).isoformat()}, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Historique : {history_path}")

    if args.install and best != ML / "models" / args.name / "weights" / "weights.json":
        target_dir = ML / "models" / args.name
        source_dir = best.parent.parent
        for artefact in ("weights/weights.json", "weights/value-weights.json", "metrics.json", "model-card.json"):
            source = source_dir / artefact
            if source.exists():
                target = target_dir / artefact
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(source, target)
        print(f"Meilleur round installe dans {target_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
