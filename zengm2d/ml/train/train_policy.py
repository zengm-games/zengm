#!/usr/bin/env python3
"""
Entrainement du modele zengm2d avec TensorFlow (spec section 12.4).

Deux taches :
  T1 — politique : predire l'action choisie par la politique de reference
       (classification 10 classes), baseline = distribution marginale ;
  T2 — valeur de possession : predire les points marques sur la possession
       (regression), baseline = moyenne du jeu d'entrainement.

Sorties : ml/models/<name>/metrics.json, model-card.json, weights/weights.json
          (format zengm2d.nn.v1, lisible par le moteur) et tfjs/ (navigateur).

    python ml/train/train_policy.py --dataset-dir ml/data/datasets/basket-v1
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import platform
import random
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "ml" / "export"))
sys.path.insert(0, str(ROOT / "ml"))

import engine_meta  # noqa: E402

FEATURE_SCHEMA = engine_meta.feature_schema()
# Schema v3 : l'espace d'actions est lu dans features.ts (PASS_TO_0..3) — ne
# plus jamais figer un litteral ici (cf. l'episode policy-v2 fantome).
ACTION_COUNT = engine_meta.action_count()
SEED = 20260920


def load_split(path: Path) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    features, labels, values = [], [], []
    with path.open(encoding="utf-8") as handle:
        for line in handle:
            if not line.strip():
                continue
            sample = json.loads(line)
            features.append(sample["features"])
            labels.append(sample["label"])
            values.append(float(sample["possessionPoints"]))
    if not features:
        raise SystemExit(f"jeu de donnees vide : {path}")
    return (
        np.asarray(features, dtype=np.float32),
        np.asarray(labels, dtype=np.float32),
        np.asarray(values, dtype=np.float32).reshape(-1, 1),
    )


def set_seeds() -> None:
    random.seed(SEED)
    np.random.seed(SEED)
    os.environ.setdefault("PYTHONHASHSEED", str(SEED))


def file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def cap_move_share(
    x: np.ndarray,
    y: np.ndarray,
    v: np.ndarray,
    share: float,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, dict]:
    """Plafonne la part des actions de placement du train (HOLD, DRIBBLE_TO).

    Le train d'imitation est sature par le placement : ~76 % des echantillons sont
    DRIBBLE_TO, et le reseau apprend l'endroit ou se poster en manquant le moment
    de tirer -- l'accord en jeu sur SHOOT_THREE se mesure a 13-18 % alors que
    DRIBBLE_TO est a 80 %. Laisser le placement sous un plafond rend les decisions
    rares a leur poids reel, sans inventer de donnees.

    Seul le train est touche : val et test gardent leur distribution, donc
    l'exactitude reste comparable d'un run a l'autre.
    """
    names = engine_meta.action_names()
    move = {names.index(name) for name in ("HOLD", "DRIBBLE_TO") if name in names}
    taken = y.argmax(axis=1)
    is_move = np.isin(taken, sorted(move))
    n_move = int(is_move.sum())
    n_other = int((~is_move).sum())
    keep_move = min(n_move, int(round(share / (1.0 - share) * n_other)))
    rng = np.random.default_rng(SEED)
    move_index = np.flatnonzero(is_move)
    kept = rng.choice(move_index, size=keep_move, replace=False)
    keep = np.sort(np.concatenate([kept, np.flatnonzero(~is_move)]))
    info = {
        "partAvant": round(n_move / len(taken), 4),
        "partApres": round(keep_move / len(keep), 4),
        "echantillonsAvant": int(len(taken)),
        "echantillonsApres": int(len(keep)),
        "plafond": share,
    }
    return x[keep], y[keep], v[keep], info


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dataset-dir", type=Path, required=True)
    parser.add_argument("--out", type=Path, default=ROOT / "ml" / "models")
    parser.add_argument("--name", default="policy-v1")
    parser.add_argument("--epochs", type=int, default=40)
    parser.add_argument("--batch-size", type=int, default=256)
    parser.add_argument("--patience", type=int, default=5)
    parser.add_argument(
        "--cap-move-share",
        type=float,
        default=None,
        help="plafond de part de HOLD/DRIBBLE_TO dans le train (equilibrage des decisions rares)",
    )
    parser.add_argument("--export-tfjs", action="store_true")
    args = parser.parse_args()

    set_seeds()
    import tensorflow as tf

    tf.random.set_seed(SEED)
    tf.keras.utils.set_random_seed(SEED)

    manifest_path = args.dataset_dir / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    x_train, y_train, v_train = load_split(args.dataset_dir / "train.jsonl")
    x_val, y_val, v_val = load_split(args.dataset_dir / "val.jsonl")
    x_test, y_test, v_test = load_split(args.dataset_dir / "test.jsonl")
    rebalance = None
    if args.cap_move_share is not None:
        x_train, y_train, v_train, rebalance = cap_move_share(x_train, y_train, v_train, args.cap_move_share)
    print(f"dataset {manifest['datasetId']} : train {x_train.shape}, val {x_val.shape}, test {x_test.shape}")
    if rebalance:
        print(f"equilibrage train : part placement {rebalance['partAvant']} -> {rebalance['partApres']}, {rebalance['echantillonsAvant']} -> {rebalance['echantillonsApres']} echantillons")

    # ---------------- T1 : politique ----------------
    policy = tf.keras.Sequential(
        [
            tf.keras.layers.Input(shape=(x_train.shape[1],)),
            tf.keras.layers.Dense(128, activation="relu"),
            tf.keras.layers.Dropout(0.1),
            tf.keras.layers.Dense(64, activation="relu"),
            tf.keras.layers.Dense(ACTION_COUNT, activation="softmax"),
        ],
        name="policy",
    )
    policy.compile(optimizer=tf.keras.optimizers.Adam(1e-3), loss="categorical_crossentropy", metrics=["accuracy"])
    history = policy.fit(
        x_train,
        y_train,
        validation_data=(x_val, y_val),
        epochs=args.epochs,
        batch_size=args.batch_size,
        verbose=2,
        callbacks=[tf.keras.callbacks.EarlyStopping(monitor="val_loss", patience=args.patience, restore_best_weights=True)],
    )

    probabilities = policy.predict(x_test, verbose=0)
    predicted = probabilities.argmax(axis=1)
    truth = y_test.argmax(axis=1)
    accuracy = float((predicted == truth).mean())
    marginal = y_train.mean(axis=0)
    baseline_accuracy = float(marginal[truth].mean())
    epsilon = 1e-9
    mean_kl = float(np.mean(np.sum(y_test * np.log((y_test + epsilon) / (probabilities + epsilon)), axis=1)))
    baseline_kl = float(np.mean(np.sum(y_test * np.log((y_test + epsilon) / (marginal + epsilon)), axis=1)))
    macro_f1 = []
    for index in range(ACTION_COUNT):
        true_positive = float(((predicted == index) & (truth == index)).sum())
        false_positive = float(((predicted == index) & (truth != index)).sum())
        false_negative = float(((predicted != index) & (truth == index)).sum())
        precision = true_positive / (true_positive + false_positive + epsilon)
        recall = true_positive / (true_positive + false_negative + epsilon)
        macro_f1.append(2 * precision * recall / (precision + recall + epsilon))
    macro_f1_value = float(np.mean(macro_f1))

    # ---------------- T2 : valeur de possession ----------------
    value_model = tf.keras.Sequential(
        [
            tf.keras.layers.Input(shape=(x_train.shape[1],)),
            tf.keras.layers.Dense(96, activation="relu"),
            tf.keras.layers.Dense(48, activation="relu"),
            tf.keras.layers.Dense(1, activation="linear"),
        ],
        name="value",
    )
    value_model.compile(optimizer=tf.keras.optimizers.Adam(1e-3), loss="mse", metrics=["mae"])
    value_history = value_model.fit(
        x_train,
        v_train,
        validation_data=(x_val, v_val),
        epochs=args.epochs,
        batch_size=args.batch_size,
        verbose=2,
        callbacks=[tf.keras.callbacks.EarlyStopping(monitor="val_loss", patience=args.patience, restore_best_weights=True)],
    )
    value_prediction = value_model.predict(x_test, verbose=0)
    mae = float(np.mean(np.abs(value_prediction - v_test)))
    baseline_mae = float(np.mean(np.abs(float(v_train.mean()) - v_test)))

    metrics = {
        "schema": "zengm2d.metrics.v1",
        "datasetId": manifest["datasetId"],
        "datasetSha256": manifest["sha256"],
        "engineVersion": manifest["engineVersion"],
        "featureSchema": FEATURE_SCHEMA,
        "createdAt": datetime.now(timezone.utc).isoformat(),
        "seed": SEED,
        "trainRebalance": rebalance,
        "environment": {
            "python": sys.version.split()[0],
            "tensorflow": tf.__version__,
            "numpy": np.__version__,
            "platform": platform.platform(),
            "machine": platform.machine(),
            "processor": platform.processor(),
        },
        "policy": {
            "loss": float(history.history["loss"][-1]),
            "valLoss": float(history.history["val_loss"][-1]),
            "accuracy": accuracy,
            "macroF1": macro_f1_value,
            "meanKl": mean_kl,
            "baselineAccuracy": baseline_accuracy,
            "baselineMeanKl": baseline_kl,
            "gain": accuracy - baseline_accuracy,
            "epochs": len(history.history["loss"]),
            "params": int(policy.count_params()),
            "history": {k: [float(v) for v in values] for k, values in history.history.items()},
        },
        "value": {
            "mae": mae,
            "baselineMae": baseline_mae,
            "gainRelative": (baseline_mae - mae) / baseline_mae if baseline_mae else 0.0,
            "epochs": len(value_history.history["loss"]),
            "params": int(value_model.count_params()),
            "history": {k: [float(v) for v in values] for k, values in value_history.history.items()},
        },
    }
    metrics["acceptance"] = {
        "policyGainAtLeast005": bool(metrics["policy"]["gain"] >= 0.05),
        "valueMaeBelowBaseline": bool(mae < baseline_mae),
    }

    model_dir = args.out / args.name
    model_dir.mkdir(parents=True, exist_ok=True)
    (model_dir / "metrics.json").write_text(json.dumps(metrics, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    policy.save(model_dir / "policy.keras")
    value_model.save(model_dir / "value.keras")

    import export_weights

    weights = export_weights.keras_to_json(
        policy,
        name=args.name,
        version=datetime.now(timezone.utc).strftime("%Y%m%d.%H%M"),
        dataset_id=manifest["datasetId"],
        metrics={"accuracy": accuracy, "baselineAccuracy": baseline_accuracy, "macroF1": macro_f1_value},
    )
    export_weights.write_json(weights, model_dir / "weights" / "weights.json")
    export_weights.write_json(
        export_weights.keras_to_json(
            value_model,
            name=f"{args.name}-value",
            version=weights["version"],
            dataset_id=manifest["datasetId"],
            metrics={"mae": mae, "baselineMae": baseline_mae},
        ),
        model_dir / "weights" / "value-weights.json",
    )

    if args.export_tfjs:
        import subprocess

        tfjs_dir = model_dir / "tfjs"
        tfjs_dir.mkdir(parents=True, exist_ok=True)
        # L'export TF.js passe par un modele SavedModel intermediaire.
        subprocess.run(
            [sys.executable, "-m", "tensorflowjs.converters.converter", "--input_format=keras", str(model_dir / "policy.keras"), str(tfjs_dir)],
            check=True,
        )

    model_card = {
        "schema": "zengm2d.model-card.v1",
        "name": args.name,
        "version": weights["version"],
        "task": "T1 politique (imitation) + T2 valeur de possession",
        "datasetId": manifest["datasetId"],
        "datasetSha256": manifest["sha256"],
        "engineVersion": manifest["engineVersion"],
        "featureSchema": FEATURE_SCHEMA,
        "architecture": {
            "policy": f"{engine_meta.feature_count()} -> 128 (relu) -> dropout 0.1 -> 64 (relu) -> {engine_meta.action_count()} (softmax)",
            "value": f"{engine_meta.feature_count()} -> 96 (relu) -> 48 (relu) -> 1 (lineaire)",
        },
        "training": {"optimizer": "Adam lr=1e-3", "batchSize": args.batch_size, "epochsMax": args.epochs, "earlyStoppingPatience": args.patience},
        "metrics": metrics,
        "weights": {"engine": f"{args.name}/weights/weights.json", "tfjs": f"{args.name}/tfjs/model.json" if args.export_tfjs else None},
        "reproduce": [
            f"python ml/data/generate_dataset.py --games {manifest.get('games', '?')} --seed-base {manifest.get('seedBase', '?')} --dataset-id {manifest['datasetId']}",
            f"python ml/train/train_policy.py --dataset-dir ml/data/datasets/{manifest['datasetId']} --name {args.name}",
        ],
    }
    (model_dir / "model-card.json").write_text(json.dumps(model_card, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print(json.dumps(metrics["acceptance"], indent=2))
    print(json.dumps({k: metrics["policy"][k] for k in ("accuracy", "baselineAccuracy", "gain", "macroF1", "meanKl")}, indent=2))
    print(json.dumps({k: metrics["value"][k] for k in ("mae", "baselineMae", "gainRelative")}, indent=2))
    print(f"Modeles et fiche ecrits dans {model_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
