"""Tests de l'equilibrage des classes du train (train_policy.cap_move_share).

    python3 -m unittest discover -s tests -v
"""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "ml"))
sys.path.insert(0, str(ROOT / "ml" / "train"))

import engine_meta  # noqa: E402
import train_policy  # noqa: E402


def toy(count_move: int, count_other: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    names = engine_meta.action_names()
    total = count_move + count_other
    taken = np.array([names.index("DRIBBLE_TO")] * count_move + [names.index("SHOOT_THREE")] * count_other)
    y = np.zeros((total, len(names)), dtype=np.float32)
    y[np.arange(total), taken] = 1.0
    x = np.arange(total, dtype=np.float32).reshape(-1, 1)
    v = np.zeros((total, 1), dtype=np.float32)
    return x, y, v


class TestActionNames(unittest.TestCase):
    def test_noms_lus_dans_le_moteur(self) -> None:
        names = engine_meta.action_names()
        self.assertEqual(len(names), engine_meta.action_count())
        # Ces noms sont les bornes de l'espace d'actions : si l'ordre bouge, cela
        # se voit ici, pas dans un index recopie a la main dans un script.
        self.assertEqual(names[0], "HOLD")
        self.assertEqual(names[1], "DRIBBLE_TO")
        self.assertIn("SPOT_UP", names)


class TestCapMoveShare(unittest.TestCase):
    def test_le_plafond_est_tenu_et_les_decisions_intactes(self) -> None:
        names = engine_meta.action_names()
        x, y, v = toy(800, 200)
        x2, y2, v2, info = train_policy.cap_move_share(x, y, v, 0.5)
        taken = y2.argmax(axis=1)
        share = float((taken == names.index("DRIBBLE_TO")).mean())
        self.assertLessEqual(share, 0.5 + 1e-9)
        # Seuls les deplacements sont sous-echantillonnes : aucune decision ne
        # doit disparaitre du train sous pretexte d'equilibrage.
        self.assertEqual(int((taken == names.index("SHOOT_THREE")).sum()), 200)
        self.assertEqual((len(x2), len(y2), len(v2)), (len(x2), len(x2), len(x2)))
        self.assertEqual(info["echantillonsAvant"], 1000)
        self.assertEqual(info["partAvant"], 0.8)

    def test_un_plafond_deja_satisfait_ne_jette_rien(self) -> None:
        x, y, v = toy(100, 200)
        x2, _, _, info = train_policy.cap_move_share(x, y, v, 0.5)
        self.assertEqual(len(x2), 300)
        self.assertEqual(info["echantillonsApres"], 300)
        self.assertEqual(info["partApres"], 0.3333)

    def test_choix_reproductible(self) -> None:
        x, y, v = toy(800, 200)
        first, _, _, _ = train_policy.cap_move_share(x, y, v, 0.4)
        second, _, _, _ = train_policy.cap_move_share(x, y, v, 0.4)
        self.assertTrue(np.array_equal(first, second))


if __name__ == "__main__":
    unittest.main()
