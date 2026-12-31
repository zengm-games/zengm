"""Tests du harnais head-to-head (ml/train/evaluate_policies.py).

    python3 -m unittest discover -s tests -v
"""
from __future__ import annotations

import json
import math
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "ml"))
sys.path.insert(0, str(ROOT / "ml" / "train"))

import evaluate_policies  # noqa: E402

GAMES = 3
SEED_BASE = 424242


class TestShardInvariance(unittest.TestCase):
    """Le decoupage du travail sur N processus ne change aucune confrontation.

    Une evaluation n'est comparable d'un run a l'autre que si la repartition des
    graines est neutre : chaque graine est independante et les rosters viennent
    d'une chaine fixe, donc 1 ou N travailleurs doivent donner la MEME liste de
    resultats, atome par atome. C'est ce que verrouille ce test ; sans lui le win
    rate mesure en parallele ne serait pas le meme objet que le win rate serial.
    """

    def _run(self, tmp: Path, workers: int) -> tuple[list[dict], dict]:
        out = tmp / f"h2h-{workers}.json"
        report = evaluate_policies.head_to_head(
            model=None,
            opponent=None,
            games=GAMES,
            seed_base=SEED_BASE,
            label=f"shards-{workers}",
            out=out,
            workers=workers,
        )
        return json.loads(out.read_text(encoding="utf-8")), report

    def test_meme_resultat_en_serial_et_en_parallele(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            serial, serial_report = self._run(tmp, 1)
            parallel, parallel_report = self._run(tmp, GAMES)
        self.assertEqual(len(serial), GAMES * 2)
        self.assertEqual(serial, parallel)
        self.assertEqual(serial_report["winRate"], parallel_report["winRate"])
        self.assertEqual(serial_report["avgMargin"], parallel_report["avgMargin"])
        self.assertEqual(serial_report["fallbacks"], parallel_report["fallbacks"])

    def test_heuristique_contre_elle_meme_est_symetrique(self) -> None:
        """Chaque graine jouee des deux cotes se gagne et se perd : parite exacte."""
        with tempfile.TemporaryDirectory() as td:
            _, report = self._run(Path(td), 2)
        self.assertEqual(report["wins"]["model"], report["wins"]["opponent"])
        self.assertEqual(report["confrontations"], GAMES * 2)

    def test_les_artefacts_temporaires_sont_nettoyes(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            self._run(tmp, 2)
            leftovers = sorted(p.name for p in tmp.iterdir())
        self.assertEqual(leftovers, ["h2h-2.json", "h2h-2.report.json"])


class TestUncertainty(unittest.TestCase):
    """L'erreur type se compte par graine, pas par confrontation."""

    def _rows(self, outcomes: dict[str, list[int]]) -> list[dict]:
        return [
            {"seed": seed, "swap": swap, "margin": 1 if won else -1}
            for seed, series in outcomes.items()
            for swap, won in enumerate(series)
        ]

    def test_se_par_graine_et_non_par_confrontation(self) -> None:
        # graine A gagne ses deux volets, B perd les siens, C split : mean 0,5
        rows = self._rows({"A": [1, 1], "B": [0, 0], "C": [1, 0]})
        u = evaluate_policies._uncertainty(rows)
        self.assertEqual(u["seeds"], 3)
        self.assertAlmostEqual(u["winRateSe"], 0.5 / math.sqrt(3), places=4)
        # La lecture naive sur les 6 confrontations sous-estimerait l'erreur :
        # c'est exactement le biais que ce champ doit empecher.
        naive = math.sqrt(0.25 / len(rows))
        self.assertGreater(u["winRateSe"], naive)
        self.assertEqual(u["winRateCi95"][0], round(0.5 - 1.96 * u["winRateSe"], 4))

    def test_graine_unique_sans_incertitude_inventee(self) -> None:
        u = evaluate_policies._uncertainty(self._rows({"A": [1, 0]}))
        self.assertIsNone(u["winRateSe"])
        self.assertIsNone(u["winRateCi95"])


if __name__ == "__main__":
    unittest.main()
