#!/usr/bin/env python3
"""
Generation du dataset d'apprentissage (spec section 12.3).

1. appelle le moteur headless (CLI Node) pour produire des echantillons bruts ;
2. separe train / validation / test **par match** (aucune fuite) ;
3. ecrit un manifeste versionne avec les empreintes SHA-256 et la version du
   moteur, referencee par le modele entraine.

    python ml/data/generate_dataset.py --games 30 --seed-base 1000 --dataset-id basket-v1
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ENGINE = ROOT / "engine"
ML = ROOT / "ml"
DEFAULT_OUT = ML / "data" / "datasets"
sys.path.insert(0, str(ML))

import engine_meta  # noqa: E402


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def engine_version() -> str:
    sim = (ENGINE / "src" / "simulation.ts").read_text(encoding="utf-8")
    for line in sim.splitlines():
        if "ENGINE_VERSION" in line and "=" in line:
            return line.split("=", 1)[1].strip().strip('";')
    return "inconnue"


def run_engine(games: int, seed_base: int, raw_path: Path, stride: int, engine_args: list[str]) -> dict:
    raw_path.parent.mkdir(parents=True, exist_ok=True)
    command = [
        "node",
        str(ENGINE / "cli.ts"),
        "generate-dataset",
        "--games",
        str(games),
        "--seed-base",
        str(seed_base),
        "--stride",
        str(stride),
        "--out",
        str(raw_path),
        *engine_args,
    ]
    print("$", " ".join(command))
    completed = subprocess.run(command, cwd=ENGINE, capture_output=True, text=True)
    sys.stdout.write(completed.stdout)
    if completed.returncode != 0:
        sys.stderr.write(completed.stderr)
        raise SystemExit(f"echec du moteur (code {completed.returncode})")
    return {"command": " ".join(command), "stdout": completed.stdout.strip()}


def split_samples(raw_path: Path) -> dict:
    """Separe les echantillons par match, puis repartit les matchs 70/15/15."""
    by_game: dict[int, list[str]] = {}
    with raw_path.open(encoding="utf-8") as handle:
        for line in handle:
            if not line.strip():
                continue
            sample = json.loads(line)
            by_game.setdefault(int(sample["gameIndex"]), []).append(line.rstrip("\n"))
    games = sorted(by_game)
    if len(games) < 6:
        raise SystemExit("au moins 6 matchs sont necessaires pour separer train/val/test sans jeu vide")
    n_train = int(round(len(games) * 0.7))
    n_val = int(round(len(games) * 0.15))
    train_games = games[:n_train]
    val_games = games[n_train : n_train + n_val]
    test_games = games[n_train + n_val :]
    return {
        "train": [g for g in train_games],
        "val": [g for g in val_games],
        "test": [g for g in test_games],
        "samples": by_game,
    }


def write_split(target: Path, games: list[int], samples: dict[int, list[str]]) -> tuple[int, int]:
    target.parent.mkdir(parents=True, exist_ok=True)
    count = 0
    with target.open("w", encoding="utf-8") as out:
        for game in games:
            for line in samples[game]:
                out.write(line + "\n")
                count += 1
    return count, len(games)


def main() -> int:
    parser = argparse.ArgumentParser(description="Genere le dataset zengm2d versionne")
    parser.add_argument("--games", type=int, default=30)
    parser.add_argument("--seed-base", type=int, default=1000)
    parser.add_argument("--dataset-id", default="basket-v1")
    parser.add_argument("--stride", type=int, default=24)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--keep-raw", action="store_true")
    # Modes avances (DAgger / RL) : passes tels quels au CLI du moteur.
    parser.add_argument("--rollout-policy", choices=["heuristic", "neural"], default="heuristic")
    parser.add_argument("--weights", type=Path, default=None, help="poids du rollout neural")
    parser.add_argument("--label", choices=["heuristic", "none"], default="heuristic")
    parser.add_argument("--keep-all", action="store_true", help="desactive filtres et sous-echantillonnage (RL)")
    parser.add_argument("--explore-epsilon", type=float, default=0.0)
    parser.add_argument("--explore-temperature", type=float, default=1.0)
    parser.add_argument("--learn-side", choices=["both", "home", "away"], default="both")
    parser.add_argument("--mirror", action="store_true", help="rejoue chaque graine en inversant les cotes")
    args = parser.parse_args()

    engine_args = ["--rollout-policy", args.rollout_policy, "--label", args.label,
                   "--learn-side", args.learn_side, "--explore-epsilon", str(args.explore_epsilon),
                   "--explore-temperature", str(args.explore_temperature)]
    if args.weights:
        engine_args += ["--weights", str(args.weights)]
    if args.keep_all:
        engine_args.append("--keep-all")
    if args.mirror:
        engine_args.append("--mirror")

    raw_path = ML / "data" / "raw" / f"seed-{args.seed_base}-games-{args.games}.jsonl"
    engine_run = run_engine(args.games, args.seed_base, raw_path, args.stride, engine_args)
    if not raw_path.exists() or raw_path.stat().st_size == 0:
        raise SystemExit("le moteur n'a produit aucun echantillon")

    split = split_samples(raw_path)
    dataset_dir = args.out / args.dataset_id
    if dataset_dir.exists():
        shutil.rmtree(dataset_dir)
    dataset_dir.mkdir(parents=True, exist_ok=True)

    counts = {}
    for name in ("train", "val", "test"):
        count, game_count = write_split(dataset_dir / f"{name}.jsonl", split[name], split["samples"])
        counts[name] = {"samples": count, "games": game_count}

    manifest = {
        "schema": "zengm2d.dataset.v2",
        "datasetId": args.dataset_id,
        "engineVersion": engine_version(),
        "featureSchema": engine_meta.feature_schema(),
        "actions": engine_meta.action_count(),
        "featureCount": engine_meta.feature_count(),
        "seedBase": args.seed_base,
        "games": args.games,
        "stride": args.stride,
        "rolloutPolicy": args.rollout_policy,
        "labelMode": args.label,
        "keepAll": args.keep_all,
        "mirror": args.mirror,
        "weights": str(args.weights) if args.weights else None,
        "samples": sum(c["samples"] for c in counts.values()),
        "split": counts,
        "gameIndexes": {"train": split["train"], "val": split["val"], "test": split["test"]},
        "sha256": {name: sha256_file(dataset_dir / f"{name}.jsonl") for name in ("train", "val", "test")},
        "rawSha256": sha256_file(raw_path),
        "createdAt": datetime.now(timezone.utc).isoformat(),
        "leakage": "aucun match n'apparait dans deux jeux de donnees (separation par gameIndex)",
        "engineRun": engine_run,
    }
    (dataset_dir / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    if not args.keep_raw:
        raw_path.unlink(missing_ok=True)

    print(json.dumps({k: manifest[k] for k in ("datasetId", "samples", "split", "sha256")}, indent=2, ensure_ascii=False))
    print(f"Manifeste : {dataset_dir / 'manifest.json'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
