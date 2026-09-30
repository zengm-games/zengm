"""Tests du RL dense (reinforce_selfplay.py).

Le premier test est celui qui AURAIT intercepte la regression historique du
socle : le gradient doit augmenter la probabilite d'une action a avantage
positif (et la reduire a avantage negatif) — c'est le signe exact de la
descente du cout -A*log p, pas son inverse.

    ml/.venv/bin/python -m unittest tests.test_rl -v  (depuis ml/)
"""
from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "ml" / "train"))

from reinforce_selfplay import BatchedNet, load_samples, masked_probs  # noqa: E402


class TestGradientSign(unittest.TestCase):
    def test_avantage_positif_augmente_la_probabilite(self) -> None:
        # 4 features, 3 actions ; on pousse l'action 1 avec A > 0.
        net = BatchedNet([4, 8, 3], output="softmax", seed=7)
        x = np.tile(np.array([0.2, -0.4, 0.9, 0.0]), (64, 1))
        a = np.ones(64, dtype=np.int64)
        mask = np.ones((64, 3), dtype=np.int64)

        before, activations = net.forward(x)
        p_before = float(before[0, 1])

        # Descente de -A * log p(a) : d_out = -A * (onehot - p).
        probs = before
        advantages = np.ones(64)
        onehot = np.zeros_like(probs)
        onehot[np.arange(64), a] = 1.0
        d_out = -advantages[:, None] * (onehot - probs)
        net.backward_step(activations, d_out, learning_rate=5e-2)

        after, _ = net.forward(x)
        p_after = float(after[0, 1])
        self.assertGreater(p_after, p_before, "un avantage positif doit augmenter la probabilite")

    def test_masque_respecte_apres_normalisation(self) -> None:
        net = BatchedNet([4, 8, 3], output="softmax", seed=11)
        x = np.asarray([[0.1, 0.2, 0.3, 0.4]])
        probs, _ = net.forward(x)
        masked = masked_probs(probs, np.asarray([[1, 0, 1]]))
        self.assertAlmostEqual(float(masked[0, 1]), 0.0, places=9)
        self.assertAlmostEqual(float(masked.sum()), 1.0, places=9)


class TestLoadSamples(unittest.TestCase):
    def test_recompense_terminale_sur_derniere_decision(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "rollout.jsonl"
            rows = [
                {"gameIndex": 0, "variant": 0, "possession": 0, "features": [0.0] * 4,
                 "mask": [1] * 3, "takenIndex": 2, "possessionPoints": 2, "margin": 1.4},
                {"gameIndex": 0, "variant": 0, "possession": 0, "features": [0.1] * 4,
                 "mask": [1] * 3, "takenIndex": 1, "possessionPoints": 0, "margin": 1.4},
            ]
            path.write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")
            data = load_samples(path, margin_weight=0.5)
            # La marge (ponderee) ne s'ajoute qu'a la DERNIERE decision du match.
            self.assertAlmostEqual(float(data["r"][0]), 2.0)
            self.assertAlmostEqual(float(data["r"][1]), 0.7)
            self.assertEqual(tuple(data["a"].tolist()), (2, 1))


if __name__ == "__main__":
    unittest.main()
