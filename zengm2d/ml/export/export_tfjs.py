#!/usr/bin/env python3
"""
Export TF.js **sans la bibliotheque tensorflowjs**.

Pourquoi : tensorflowjs 4.x est incompatible avec TensorFlow >= 2.16
(tf.compat.v1.estimator supprime) et reference np.object (supprime dans
numpy 2). Le format "layers" de TF.js est stable et documente :
  model.json      = { modelTopology (Keras JSON), weightsManifest, format }
  group1-shard1of1.bin = poids concatene float32 little-endian

Cette reimplementation produit exactement ce format, puis verifie le
round-trip (relire le binaire et comparer bit a bit aux poids du modele).

    python ml/export/export_tfjs.py --model ml/models/policy-v1/policy.keras --out ml/models/policy-v1/tfjs
"""
from __future__ import annotations

import argparse
import json
import shutil
from pathlib import Path


def export_layers_model(model, out_dir: Path) -> dict:
    topology = json.loads(model.to_json())
    specs = []
    buffers = []
    for layer in model.layers:
        weights = layer.get_weights()
        if not weights:
            continue  # Dropout et autres couches sans parametres
        kernel, bias = weights[0], weights[1]
        specs.append({"name": f"{layer.name}/kernel", "shape": list(kernel.shape), "dtype": "float32"})
        specs.append({"name": f"{layer.name}/bias", "shape": list(bias.shape), "dtype": "float32"})
        buffers.append(kernel.tobytes())
        buffers.append(bias.tobytes())
    payload = {
        "modelTopology": topology,
        "weightsManifest": [
            {"paths": ["group1-shard1of1.bin"], "weights": specs}
        ],
        "format": "layers-model",
        "generatedBy": "zengm2d ml/export/export_tfjs.py (sans tensorflowjs)",
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "model.json").write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    (out_dir / "group1-shard1of1.bin").write_bytes(b"".join(buffers))
    return {"specs": len(specs), "bytes": sum(len(b) for b in buffers)}


def verify_round_trip(model, out_dir: Path) -> bool:
    """Relit le binaire exporte et le compare bit a bit aux poids du modele."""
    blob = (out_dir / "group1-shard1of1.bin").read_bytes()
    manifest = json.loads((out_dir / "model.json").read_text(encoding="utf-8"))
    specs = manifest["weightsManifest"][0]["weights"]
    offset = 0
    ok = True
    expected = []
    for layer in model.layers:
        weights = layer.get_weights()
        if not weights:
            continue
        expected.extend([("kernel", weights[0]), ("bias", weights[1])])
    if len(specs) != len(expected):
        return False
    import numpy as np

    for spec, (kind, array) in zip(specs, expected):
        size = int(np.prod(spec["shape"]))
        chunk = blob[offset : offset + size * 4]
        offset += size * 4
        read_back = np.frombuffer(chunk, dtype="<f4").reshape(spec["shape"])
        if kind == "kernel":
            same = bool(np.array_equal(read_back, array.astype("<f4")))
        else:
            same = bool(np.array_equal(read_back, array.astype("<f4")))
        ok = ok and same and spec["name"].endswith(kind)
    return ok


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()

    import tensorflow as tf

    model = tf.keras.models.load_model(args.model)
    if args.out.exists():
        shutil.rmtree(args.out)
    summary = export_layers_model(model, args.out)
    round_trip = verify_round_trip(model, args.out)
    size = (args.out / "group1-shard1of1.bin").stat().st_size
    print(f"Modele TF.js ecrit dans {args.out / 'model.json'} ({summary['specs']} tenseurs, {size} octets)")
    print(f"Round-trip bit a bit : {'OK' if round_trip else 'ECHEC'}")
    return 0 if round_trip else 1


if __name__ == "__main__":
    raise SystemExit(main())
