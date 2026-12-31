#!/usr/bin/env python3
"""
Entraineur de reference SANS TensorFlow (repli documente, spec section 12.4).

Il execute la meme procedure que `ml/train/train_policy.py` (memes features,
memes jeux de donnees, meme famille de modele, meme optimiseur Adam) avec un
reseau volontairement plus petit, afin de rester executable sur CPU et sans
dependance lourde. Il produit les memes artefacts (`metrics.json`,
`weights/weights.json` au format `zengm2d.nn.v1`), ce qui permet :
  - de valider le pipeline de bout en bout quand TensorFlow ne peut pas etre
    installe dans l'environnement ;
  - de verifier l'inference du moteur avec un modele reellement entraine.

Le chemin nominal reste TensorFlow (`ml/train/train_policy.py`).

    python ml/ref/reference_trainer.py --dataset-dir ml/data/datasets/basket-v1
"""
from __future__ import annotations

import argparse
import json
import math
import platform
import random
import sys
from datetime import datetime, timezone
from pathlib import Path

try:  # numpy accelere fortement l'entrainement ; le code reste utilisable sans.
    import numpy as np  # type: ignore
except ImportError:  # pragma: no cover
    np = None

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "ml"))

import engine_meta  # noqa: E402

SEED = 20260920
# Lus dans engine/src/features.ts : jamais de litteral recopie (episode v2).
FEATURE_SCHEMA = engine_meta.feature_schema()
ACTION_COUNT = engine_meta.action_count()
PLAYER_FEATURE_COUNT = int((engine_meta.feature_count() - 14) / 10)


def load_split(path: Path, limit: int | None = None):
    features, labels, values = [], [], []
    with path.open(encoding="utf-8") as handle:
        for line in handle:
            if not line.strip():
                continue
            sample = json.loads(line)
            features.append([float(v) for v in sample["features"]])
            labels.append([float(v) for v in sample["label"]])
            values.append(float(sample["possessionPoints"]))
    if limit is not None and len(features) > limit:
        features, labels, values = features[:limit], labels[:limit], values[:limit]
    return features, labels, values


def matmul(a, b):
    if np is not None:
        # Les entrees viennent parfois de listes simples (chargeur de dataset) :
        # `list @ list` leve une TypeError, et le repli pur-Python n'est atteint
        # que quand numpy est absent. On convertit, on ne change pas de methode.
        return (np.asarray(a, dtype=float) @ np.asarray(b, dtype=float)).tolist()
    rows = len(a)
    cols = len(b[0])
    inner = len(b)
    out = [[0.0] * cols for _ in range(rows)]
    for i in range(rows):
        row = a[i]
        target = out[i]
        for k in range(inner):
            value = row[k]
            if value == 0.0:
                continue
            brow = b[k]
            for j in range(cols):
                target[j] += value * brow[j]
    return out


def matvec(matrix, vector):
    if np is not None:
        return (np.asarray(matrix, dtype=float) @ np.asarray(vector, dtype=float)).tolist()
    out = []
    for row in matrix:
        total = 0.0
        for k, value in enumerate(row):
            total += value * vector[k]
        out.append(total)
    return out


def softmax(values):
    maximum = max(values)
    exp = [math.exp(v - maximum) for v in values]
    total = sum(exp)
    return [v / total for v in exp]


def relu(values):
    return [v if v > 0 else 0.0 for v in values]


class Dense:
    def __init__(self, inputs: int, outputs: int, activation: str, rng: random.Random):
        self.inputs = inputs
        self.outputs = outputs
        self.activation = activation
        scale = math.sqrt(2.0 / inputs) if activation == "relu" else math.sqrt(1.0 / inputs)
        self.weights = [[rng.gauss(0, scale) for _ in range(inputs)] for _ in range(outputs)]
        self.bias = [0.0] * outputs
        self.gradW = [[0.0] * inputs for _ in range(outputs)]
        self.gradB = [0.0] * outputs
        self.mW = [[0.0] * inputs for _ in range(outputs)]
        self.vW = [[0.0] * inputs for _ in range(outputs)]
        self.mB = [0.0] * outputs
        self.vB = [0.0] * outputs
        self.lastInput = None
        self.lastOutput = None

    def forward(self, vector):
        self.lastInput = vector
        pre = matvec(self.weights, vector)
        pre = [pre[i] + self.bias[i] for i in range(self.outputs)]
        if self.activation == "relu":
            out = relu(pre)
        elif self.activation == "softmax":
            out = softmax(pre)
        else:
            out = pre
        self.lastOutput = out
        return out

    def backward(self, gradOutput):
        if self.activation == "relu":
            grad = [gradOutput[i] if self.lastOutput[i] > 0 else 0.0 for i in range(self.outputs)]
        else:
            grad = gradOutput
        gradInput = [0.0] * self.inputs
        for i in range(self.outputs):
            g = grad[i]
            if g == 0.0:
                continue
            self.gradB[i] += g
            row = self.weights[i]
            gradW = self.gradW[i]
            for j in range(self.inputs):
                value = self.lastInput[j]
                if value != 0.0:
                    gradW[j] += g * value
                gradInput[j] += g * row[j]
        return gradInput


class Network:
    def __init__(self, sizes: list[int], activations: list[str], rng: random.Random):
        self.layers = [Dense(sizes[i], sizes[i + 1], activations[i], rng) for i in range(len(activations))]

    def forward(self, vector):
        out = vector
        for layer in self.layers:
            out = layer.forward(out)
        return out

    def zero_grad(self):
        for layer in self.layers:
            for i in range(layer.outputs):
                layer.gradB[i] = 0.0
                row = layer.gradW[i]
                for j in range(layer.inputs):
                    row[j] = 0.0

    def backward(self, inputVector, gradOutput):
        grad = gradOutput
        for layer in reversed(self.layers):
            grad = layer.backward(grad)

    def step(self, learning_rate: float, batch_size: int, beta1=0.9, beta2=0.999, eps=1e-8, step_index=1):
        for layer in self.layers:
            for i in range(layer.outputs):
                gradient = layer.gradB[i] / batch_size
                layer.mB[i] = beta1 * layer.mB[i] + (1 - beta1) * gradient
                layer.vB[i] = beta2 * layer.vB[i] + (1 - beta2) * gradient * gradient
                m_hat = layer.mB[i] / (1 - beta1**step_index)
                v_hat = layer.vB[i] / (1 - beta2**step_index)
                layer.bias[i] -= learning_rate * m_hat / (math.sqrt(v_hat) + eps)
                row = layer.gradW[i]
                m_row = layer.mW[i]
                v_row = layer.vW[i]
                weights = layer.weights[i]
                for j in range(layer.inputs):
                    gradient = row[j] / batch_size
                    m_row[j] = beta1 * m_row[j] + (1 - beta1) * gradient
                    v_row[j] = beta2 * v_row[j] + (1 - beta2) * gradient * gradient
                    m_hat = m_row[j] / (1 - beta1**step_index)
                    v_hat = v_row[j] / (1 - beta2**step_index)
                    weights[j] -= learning_rate * m_hat / (math.sqrt(v_hat) + eps)

    def to_json(self, name: str, dataset_id: str, version: str, input_size: int, output_size: int, metrics: dict) -> dict:
        return {
            "schema": "zengm2d.nn.v1",
            "name": name,
            "version": version,
            "datasetId": dataset_id,
            "inputSize": input_size,
            "outputSize": output_size,
            "featureSchema": FEATURE_SCHEMA,
            "layers": [
                {"weights": layer.weights, "bias": layer.bias, "activation": layer.activation}
                for layer in self.layers
            ],
            "metrics": metrics,
        }


def train_classifier(samples, labels, val_samples, val_labels, hidden, epochs, batch_size, learning_rate, rng):
    network = Network([len(samples[0]), hidden[0], hidden[1], ACTION_COUNT], ["relu", "relu", "softmax"], rng)
    history = []
    best = None
    best_loss = float("inf")
    step_index = 0
    for epoch in range(epochs):
        order = list(range(len(samples)))
        rng.shuffle(order)
        for start in range(0, len(order), batch_size):
            batch = order[start : start + batch_size]
            if not batch:
                continue
            network.zero_grad()
            for index in batch:
                probabilities = network.forward(samples[index])
                target = labels[index]
                grad = [probabilities[i] - target[i] for i in range(ACTION_COUNT)]
                network.backward(samples[index], grad)
            step_index += 1
            network.step(learning_rate, len(batch), step_index=step_index)
        train_loss = cross_entropy(network, samples, labels)
        val_loss = cross_entropy(network, val_samples, val_labels)
        history.append({"epoch": epoch + 1, "loss": train_loss, "valLoss": val_loss})
        print(f"  epoch {epoch + 1}/{epochs} — loss {train_loss:.4f} — val {val_loss:.4f}")
        if val_loss < best_loss:
            best_loss = val_loss
            best = [[layer.weights, layer.bias] for layer in network.layers]
    if best:
        for layer, (weights, bias) in zip(network.layers, best):
            layer.weights = weights
            layer.bias = bias
    return network, history


def cross_entropy(network, samples, labels):
    total = 0.0
    for index in range(len(samples)):
        probabilities = network.forward(samples[index])
        target = labels[index]
        for i in range(len(target)):
            if target[i] > 0:
                total -= math.log(max(1e-9, probabilities[i]))
    return total / max(1, len(samples))


def augment_features(features):
    """Features derivees pour T2 : forces collectives et termes non lineaires.

    L'agregation par equipe rend la valeur de possession beaucoup plus
    apprenable qu'un vecteur brut, sans changer le schema du dataset
    (l'augmentation est une etape du modele, pas des donnees). Les offsets
    suivent PLAYER_FEATURE_COUNT (13 en schema v3), pas un litteral.
    """
    out = list(features)
    pf = PLAYER_FEATURE_COUNT
    base = 10 * pf

    # Par joueur : 7 = tir, 8 = passe, 9 = defense, 10 = rebond ; joueurs
    # 0-4 = equipe 0, 5-9 = equipe 1.
    def mean_attr(team, offset):
        values = [features[team * 5 * pf + index * pf + offset] for index in range(5)]
        return sum(values) / 5.0

    attack0 = mean_attr(0, 7)
    attack1 = mean_attr(1, 7)
    defense0 = mean_attr(0, 9)
    defense1 = mean_attr(1, 9)
    rebound0 = mean_attr(0, 10)
    rebound1 = mean_attr(1, 10)
    passing0 = mean_attr(0, 8)
    passing1 = mean_attr(1, 8)
    gap = attack0 - defense1 - (attack1 - defense0)
    out.extend(
        [
            attack0,
            attack1,
            defense0,
            defense1,
            gap,
            rebound0 - rebound1,
            passing0 - passing1,
            features[base + 0] ** 2,  # shotClock
            features[base + 1] ** 2,  # period
            features[base + 10] * features[base + 11],  # altitude x distance au panier
        ]
    )
    return out


def solve_ridge(samples, targets, lambda_reg=1e-3):
    """Regression ridge par equations normales (T2, sans dependance)."""
    if np is not None:
        matrix = np.asarray(samples, dtype=float)
        vector = np.asarray(targets, dtype=float)
        d = matrix.shape[1]
        a = matrix.T @ matrix + lambda_reg * np.eye(d)
        b = matrix.T @ vector
        return np.linalg.solve(a, b).tolist(), None
    d = len(samples[0])
    ata = [[0.0] * d for _ in range(d)]
    atb = [0.0] * d
    for index, row in enumerate(samples):
        target = targets[index]
        for i in range(d):
            ri = row[i]
            if ri == 0.0:
                continue
            atb[i] += ri * target
            ata_row = ata[i]
            for j in range(d):
                ata_row[j] += ri * row[j]
    for i in range(d):
        ata[i][i] += lambda_reg
    # Elimination de Gauss avec pivot partiel.
    for col in range(d):
        pivot = max(range(col, d), key=lambda r: abs(ata[r][col]))
        if abs(ata[pivot][col]) < 1e-12:
            continue
        if pivot != col:
            ata[col], ata[pivot] = ata[pivot], ata[col]
            atb[col], atb[pivot] = atb[pivot], atb[col]
        factor = ata[col][col]
        for j in range(col, d):
            ata[col][j] /= factor
        atb[col] /= factor
        for r in range(d):
            if r == col:
                continue
            factor = ata[r][col]
            if factor == 0.0:
                continue
            for j in range(col, d):
                ata[r][j] -= factor * ata[col][j]
            atb[r] -= factor * atb[col]
    return atb, None


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dataset-dir", type=Path, required=True)
    parser.add_argument("--out", type=Path, default=ROOT / "ml" / "models")
    parser.add_argument("--name", default="policy-ref")
    parser.add_argument("--epochs", type=int, default=10)
    parser.add_argument("--batch-size", type=int, default=64)
    parser.add_argument("--max-samples", type=int, default=1600)
    parser.add_argument("--hidden", default="32,24")
    args = parser.parse_args()

    rng = random.Random(SEED)
    manifest = json.loads((args.dataset_dir / "manifest.json").read_text(encoding="utf-8"))
    train_x, train_y, _ = load_split(args.dataset_dir / "train.jsonl", args.max_samples)
    val_x, val_y, _ = load_split(args.dataset_dir / "val.jsonl", 400)
    test_x, test_y, _ = load_split(args.dataset_dir / "test.jsonl", 800)
    hidden = [int(v) for v in args.hidden.split(",")]
    print(f"entraineur de reference (sans TensorFlow) — dataset {manifest['datasetId']} — train {len(train_x)}")

    network, history = train_classifier(
        train_x, train_y, val_x, val_y, hidden, args.epochs, args.batch_size, 1e-3, rng
    )

    # T2 : valeur de possession par regression ridge sur les memes features.
    full_train_x, full_train_y, full_train_v = load_split(args.dataset_dir / "train.jsonl", 20000)
    test_x_full, _test_y_full, test_v = load_split(args.dataset_dir / "test.jsonl", 2000)
    # T2 estime la valeur d'ACTION (Q) : les points restants dependent surtout
    # de l'action choisie (tirer maintenant ou continuer), pas seulement de
    # l'etat. On ajoute donc l'action one-hot aux features du modele de valeur.
    train_aug = [augment_features(row) + list(full_train_y[index]) for index, row in enumerate(full_train_x)]
    test_aug = [augment_features(row) + list(_test_y_full[index]) for index, row in enumerate(test_x_full)]
    value_weights, _ = solve_ridge(train_aug, full_train_v)
    value_prediction = []
    for row in test_aug:
        value_prediction.append(sum(w * f for w, f in zip(value_weights, row)))
    value_mae = sum(abs(prediction - actual) for prediction, actual in zip(value_prediction, test_v)) / len(test_v)
    value_mean = sum(full_train_v) / len(full_train_v)
    value_baseline_mae = sum(abs(value_mean - actual) for actual in test_v) / len(test_v)

    correct = 0
    marginals = [sum(row[i] for row in train_y) / len(train_y) for i in range(ACTION_COUNT)]
    baseline_correct = 0.0
    for index in range(len(test_x)):
        probabilities = network.forward(test_x[index])
        predicted = probabilities.index(max(probabilities))
        truth = test_y[index].index(1)
        if predicted == truth:
            correct += 1
        baseline_correct += marginals[truth]
    accuracy = correct / max(1, len(test_x))
    baseline_accuracy = baseline_correct / max(1, len(test_x))

    version = datetime.now(timezone.utc).strftime("%Y%m%d.%H%M")
    metrics = {
        "schema": "zengm2d.metrics.v1",
        "backend": "reference_trainer (stdlib" + (" + numpy" if np is not None else ", sans numpy") + ")",
        "datasetId": manifest["datasetId"],
        "datasetSha256": manifest["sha256"],
        "engineVersion": manifest["engineVersion"],
        "featureSchema": FEATURE_SCHEMA,
        "createdAt": datetime.now(timezone.utc).isoformat(),
        "seed": SEED,
        "environment": {"python": sys.version.split()[0], "numpy": getattr(np, "__version__", None), "platform": platform.platform()},
        "policy": {
            "accuracy": accuracy,
            "baselineAccuracy": baseline_accuracy,
            "gain": accuracy - baseline_accuracy,
            "epochs": len(history),
            "architecture": f"{len(train_x[0])} -> {hidden[0]} (relu) -> {hidden[1]} (relu) -> {ACTION_COUNT} (softmax)",
            "samples": len(train_x),
            "history": history,
        },
        "value": {
            "mae": value_mae,
            "baselineMae": value_baseline_mae,
            "gainRelative": (value_baseline_mae - value_mae) / value_baseline_mae if value_baseline_mae else 0.0,
            "model": "regression ridge (features + derivees + action one-hot), lambda=1e-3",
            "samples": len(full_train_x),
        },
        "note": "Repli documente : le chemin nominal est TensorFlow (ml/train/train_policy.py).",
    }
    metrics["acceptance"] = {
        "policyGainAtLeast005": bool(metrics["policy"]["gain"] >= 0.05),
        "valueMaeBelowBaseline": bool(value_mae < value_baseline_mae),
    }

    model_dir = args.out / args.name
    model_dir.mkdir(parents=True, exist_ok=True)
    (model_dir / "metrics.json").write_text(json.dumps(metrics, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    payload = network.to_json(
        args.name,
        manifest["datasetId"],
        version,
        len(train_x[0]),
        ACTION_COUNT,
        {"accuracy": accuracy, "baselineAccuracy": baseline_accuracy},
    )
    weights_path = model_dir / "weights" / "weights.json"
    weights_path.parent.mkdir(parents=True, exist_ok=True)
    weights_path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(metrics["policy"], indent=2)[:400])
    print(f"Fiche et poids ecrits dans {model_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
