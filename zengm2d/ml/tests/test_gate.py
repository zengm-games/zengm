"""Porte cinematique : le filet doit tenir, et il doit rompre si on le degrade."""

import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "ml"))

from tracking.ingest import GATE, gate_rows  # noqa: E402

REPORTS = Path(__file__).resolve().parents[2] / "reports"


def load(name: str) -> dict:
    return json.loads((REPORTS / name).read_text())


class TestPorteCinematique(unittest.TestCase):
    def test_le_referentiel_committed_satisfait_toutes_les_clauses(self) -> None:
        rows = gate_rows(load("kinematique-reel.json"), load("kinematique-moteur.json"))
        rouges = [f"{r['metric']}/{r['quantile']} {r['detail']}" for r in rows if not r["ok"]]
        self.assertEqual(rouges, [], f"porte franchie : {rouges}")
        self.assertEqual(len(rows), len(GATE), "une clause ne trouve pas sa grandeur")

    def test_une_degradation_de_l_encellule_est_vue(self) -> None:
        engine = load("kinematique-moteur.json")
        engine["metrics"]["offense_hull_area_m2"]["p50"]["median"] = 12.0
        rows = [r for r in gate_rows(load("kinematique-reel.json"), engine) if not r["ok"]]
        self.assertEqual([r["metric"] for r in rows], ["offense_hull_area_m2"])

    def test_des_appuis_impossibles_sont_vus(self) -> None:
        engine = load("kinematique-moteur.json")
        # Deux demi-tours par seconde sur la moitie des echantillons.
        engine["metrics"]["turn_rate_radps"]["p90"]["median"] = 9.0
        engine["metrics"]["decel_mps2"]["p99"]["median"] = 11.0
        rows = {r["metric"] for r in gate_rows(load("kinematique-reel.json"), engine) if not r["ok"]}
        self.assertIn("turn_rate_radps", rows)
        self.assertIn("decel_mps2", rows)

if __name__ == "__main__":
    unittest.main()
