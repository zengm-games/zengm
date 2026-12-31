#!/usr/bin/env python3
"""
Export d'un modele Keras vers le format JSON consomme par `NeuralNet` (moteur).

Format : zengm2d.nn.v1
    {"schema", "name", "version", "datasetId", "inputSize", "outputSize",
     "featureSchema", "layers": [{"weights": [[...]], "bias": [...], "activation": "relu|softmax|linear"}]}

Ce format permet une inference sans `@tensorflow/tfjs` (mode degrade garanti).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import engine_meta  # noqa: E402


def keras_to_json(model, name: str, version: str, dataset_id: str, metrics: dict | None = None, feature_schema: str = engine_meta.feature_schema()) -> dict:
    layers = []
    for layer in model.layers:
        weights = layer.get_weights()
        if not weights:
            continue
        kernel, bias = weights[0], weights[1] if len(weights) > 1 else None
        if kernel is None or bias is None:
            continue
        # Keras stocke (entrees, sorties) ; le moteur attend [sortie][entree].
        transposed = [[float(kernel[i][j]) for i in range(len(kernel))] for j in range(len(kernel[0]))]
        activation = "linear"
        config = layer.get_config() if hasattr(layer, "get_config") else {}
        raw = str(config.get("activation", "linear"))
        if "relu" in raw:
            activation = "relu"
        elif "softmax" in raw:
            activation = "softmax"
        layers.append({"weights": transposed, "bias": [float(b) for b in bias], "activation": activation})
    return {
        "schema": "zengm2d.nn.v1",
        "name": name,
        "version": version,
        "datasetId": dataset_id,
        "inputSize": int(model.input_shape[-1]),
        "outputSize": int(model.output_shape[-1]),
        "featureSchema": feature_schema,
        "layers": layers,
        "metrics": {k: float(v) for k, v in (metrics or {}).items() if isinstance(v, (int, float))},
    }


def write_json(payload: dict, path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    return path
