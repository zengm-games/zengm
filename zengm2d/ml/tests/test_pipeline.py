"""Tests du pipeline de donnees zengm2d (stdlib uniquement).

    python3 -m unittest discover -s tests -v
"""
from __future__ import annotations

import hashlib
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "ml"))

import engine_meta  # noqa: E402
from ref.reference_trainer import augment_features  # noqa: E402


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


class TestPipeline(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.temp = tempfile.TemporaryDirectory()
        cls.dataset_dir = Path(cls.temp.name) / "basket-ci"
        result = subprocess.run(
            [
                sys.executable,
                str(ROOT / "ml" / "data" / "generate_dataset.py"),
                "--games",
                "6",
                "--seed-base",
                "777",
                "--dataset-id",
                "basket-ci",
                "--out",
                str(Path(cls.temp.name)),
            ],
            capture_output=True,
            text=True,
            cwd=ROOT,
        )
        if result.returncode != 0:
            raise RuntimeError(f"generation echouee: {result.stderr[-2000:]}")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.temp.cleanup()

    def test_manifest_coherent(self) -> None:
        manifest = json.loads((self.dataset_dir / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["schema"], "zengm2d.dataset.v2")
        self.assertEqual(manifest["featureSchema"], engine_meta.feature_schema())
        self.assertEqual(manifest["featureCount"], engine_meta.feature_count())
        for name in ("train", "val", "test"):
            digest = sha256_file(self.dataset_dir / f"{name}.jsonl")
            self.assertEqual(manifest["sha256"][name], digest, f"empreinte {name} invalide")
            self.assertGreater(manifest["split"][name]["games"], 0, f"jeu {name} vide")
            self.assertGreater(manifest["split"][name]["samples"], 0)

    def test_aucune_fuite_entre_jeux(self) -> None:
        manifest = json.loads((self.dataset_dir / "manifest.json").read_text(encoding="utf-8"))
        sets = [set(manifest["gameIndexes"][name]) for name in ("train", "val", "test")]
        self.assertFalse(sets[0] & sets[1], "un match est present dans train ET val")
        self.assertFalse(sets[0] & sets[2], "un match est present dans train ET test")
        self.assertFalse(sets[1] & sets[2], "un match est present dans val ET test")
        self.assertTrue(sets[0], "le jeu d'entrainement est vide")

    def test_format_des_echantillons(self) -> None:
        manifest = json.loads((self.dataset_dir / "manifest.json").read_text(encoding="utf-8"))
        total = 0
        with (self.dataset_dir / "train.jsonl").open(encoding="utf-8") as handle:
            for line in handle:
                sample = json.loads(line)
                self.assertEqual(len(sample["features"]), engine_meta.feature_count())
                self.assertEqual(len(sample["label"]), engine_meta.action_count())
                self.assertEqual(sum(sample["label"]), 1)
                self.assertEqual(len(sample["mask"]), engine_meta.action_count())
                self.assertIsInstance(sample["possessionPoints"], (int, float))
                total += 1
        self.assertEqual(total, manifest["split"]["train"]["samples"])

    def test_features_derivees(self) -> None:
        augmented = augment_features([0.1] * engine_meta.feature_count())
        self.assertEqual(len(augmented), engine_meta.feature_count() + 10)
        for value in augmented[engine_meta.feature_count():]:
            self.assertIsInstance(value, float)

    def test_entrainement_bout_en_bout(self) -> None:
        models_dir = Path(self.temp.name) / "models"
        result = subprocess.run(
            [
                sys.executable,
                str(ROOT / "ml" / "ref" / "reference_trainer.py"),
                "--dataset-dir",
                str(self.dataset_dir),
                "--out",
                str(models_dir),
                "--name",
                "ci",
                "--max-samples",
                "300",
                "--epochs",
                "2",
                "--hidden",
                "16,12",
            ],
            capture_output=True,
            text=True,
            cwd=ROOT,
        )
        self.assertEqual(result.returncode, 0, result.stderr[-1500:])
        metrics = json.loads((models_dir / "ci" / "metrics.json").read_text(encoding="utf-8"))
        self.assertIn("accuracy", metrics["policy"])
        self.assertIn("baselineAccuracy", metrics["policy"])
        self.assertIn("mae", metrics["value"])
        self.assertIn("acceptance", metrics)
        weights = json.loads((models_dir / "ci" / "weights" / "weights.json").read_text(encoding="utf-8"))
        self.assertEqual(weights["schema"], "zengm2d.nn.v1")
        self.assertEqual(weights["inputSize"], engine_meta.feature_count())
        self.assertEqual(weights["outputSize"], engine_meta.action_count())
        self.assertEqual(len(weights["layers"]), 3)
        first = weights["layers"][0]
        self.assertEqual(len(first["weights"]), 16)
        self.assertEqual(len(first["weights"][0]), engine_meta.feature_count())
        self.assertEqual(len(first["bias"]), 16)


if __name__ == "__main__":
    unittest.main()
