"""Tests du module de metriques cinematiques (stdlib + numpy uniquement).

    cd zengm2d/ml && .venv/bin/python -m unittest discover -s tests -v

Ces metriques servent a juger le moteur : une erreur ici se lirait comme un defaut
de comportement du jeu. Chaque test pose une trajectoire synthetique dont la
reponse est connue par construction.
"""
from __future__ import annotations

import math
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "ml"))

from tracking.kinematics import (  # noqa: E402
    FEET_TO_METERS,
    _hull_area,
    kinematics,
    resample,
)


def straight(speed: float, seconds: float, hz: float = 25.0, start=(0.0, 0.0)):
    frames = []
    for i in range(int(seconds * hz) + 1):
        t = i / hz
        frames.append(
            {
                "t": t,
                "players": [(1, 0, start[0] + speed * t, start[1])],
                "ball": (start[0] + speed * t, start[1]),
            }
        )
    return frames


class TestVitesses(unittest.TestCase):
    def test_ligne_droite_a_vitesse_constante(self) -> None:
        result = kinematics(straight(5.0, 4.0))
        speed = result["metrics"]["speed_mps"]
        self.assertAlmostEqual(speed["p50"], 5.0, places=2)
        self.assertAlmostEqual(speed["max"], 5.0, places=2)
        # Pas de changement de direction ni de rythme sur une ligne droite.
        self.assertLess(result["metrics"]["accel_mps2"]["p90"], 0.5)
        self.assertLess(result["metrics"]["decel_mps2"]["p90"], 0.5)
        self.assertLess(result["metrics"]["turn_rate_radps"]["p90"], 0.2)
        # 5 m/s = 300 m par minute.
        self.assertAlmostEqual(result["metrics"]["distance_per_minute_m"]["p50"], 300.0, delta=6.0)

    def test_freinage_distinct_de_acceleration(self) -> None:
        """Un joueur qui s'arrete doit marquer en deceleration, pas en acceleration."""
        hz = 25.0
        seconds = 1.0
        v0 = 6.0
        frames = []
        distance = 0.0
        for i in range(int(seconds * hz) + 1):
            t = i / hz
            speed = v0 * (1 - t / seconds)  # deceleration reguliere jusqu'a l'arret
            distance += speed / hz
            frames.append({"t": t, "players": [(1, 0, distance, 5.0)], "ball": None})
        result = kinematics(frames)
        self.assertGreater(result["metrics"]["decel_mps2"]["p50"], 3.0)
        self.assertLess(result["metrics"]["accel_mps2"]["p50"], 0.5)

    def test_cercle_vitesse_constante_tourne_sans_accelerer(self) -> None:
        """Distinction fondamentale : accelerer = changer de norme; tourner = changer de cap."""
        radius = 2.0
        speed = 4.0
        omega = speed / radius
        hz = 25.0
        frames = []
        for i in range(int(4.0 * hz) + 1):
            t = i / hz
            frames.append(
                {
                    "t": t,
                    "players": [(1, 0, radius * math.cos(omega * t), radius * math.sin(omega * t))],
                    "ball": None,
                }
            )
        result = kinematics(frames)
        self.assertAlmostEqual(result["metrics"]["speed_mps"]["p50"], speed, delta=0.3)
        # Vitesse tangentielle constante => acceleration tangentielle ~ nulle...
        self.assertLess(result["metrics"]["accel_mps2"]["p90"], 1.0)
        # ... mais vitesse angulaire = v / r = 2 rad/s.
        self.assertAlmostEqual(result["metrics"]["turn_rate_radps"]["p50"], omega, delta=0.4)


class TestResamplage(unittest.TestCase):
    def test_60hz_vers_25hz_conserve_le_mouvement(self) -> None:
        frames = straight(4.0, 3.0, hz=60.0)
        out = resample(frames, 25.0)
        self.assertGreater(len(out), int(2.5 * 25))
        self.assertLess(len(out), 3 * 25 + 2)
        self.assertAlmostEqual(out[-1]["t"], frames[-1]["t"], delta=0.05)
        # Vitesse inchangee par le reechantillonnage (interpolation lineaire sur
        # un mouvement rectiligne uniforme).
        before = kinematics(frames)["metrics"]["speed_mps"]["p50"]
        after = kinematics(out)["metrics"]["speed_mps"]["p50"]
        self.assertAlmostEqual(before, after, delta=0.15)

    def test_sequences_courtes_ne_cassent_rien(self) -> None:
        self.assertEqual(kinematics([])["metrics"], {})
        self.assertEqual(kinematics(straight(1.0, 0.02))["metrics"], {})
        self.assertEqual(resample([], 25.0), [])


class TestGeometrieCollective(unittest.TestCase):
    def test_espacement_et_enveloppe(self) -> None:
        # Rectangle de 10 x 5 m aux quatre coins + un interieur.
        corners = [(0.0, 0.0), (10.0, 0.0), (10.0, 5.0), (0.0, 5.0)]
        players = [(i, 0, x, y) for i, (x, y) in enumerate(corners)] + [(4, 0, 5.0, 2.5)]
        area = _hull_area([(x, y) for x, y in corners])
        self.assertAlmostEqual(area, 50.0, places=6)
        frames = [{"t": i / 25, "players": players, "ball": (5.0, 2.5)} for i in range(30)]
        result = kinematics(frames)
        # Plus proche voisin : 5,0 m pour l'interieur, 10 ou 5 pour les coins.
        self.assertGreater(result["metrics"]["nearest_teammate_m"]["p50"], 4.0)
        self.assertAlmostEqual(result["metrics"]["offense_hull_area_m2"]["p50"], 50.0, delta=1.0)

    def test_conversions_unites(self) -> None:
        self.assertAlmostEqual(FEET_TO_METERS, 0.3048, places=6)
        # 94 x 50 pieds = 28,65 x 15,24 m : la dimension du terrain du moteur.
        self.assertAlmostEqual(94 * FEET_TO_METERS, 28.6512, places=3)
        self.assertAlmostEqual(50 * FEET_TO_METERS, 15.24, places=3)


class TestTeleportations(unittest.TestCase):
    """Un repositionnement brutal n'est pas un sprint : il doit etre ecarte et compte."""

    def test_un_saut_de_position_ne_donnerait_pas_vitesses_et_accelerations(self) -> None:
        frames = straight(2.0, 1.0)
        # Teleportation a 30 m plus loin en un pas de 40 ms => ~750 m/s.
        last = frames[-1]
        frames.append(
            {
                "t": last["t"] + 0.04,
                "players": [(1, 0, last["players"][0][2] + 30.0, last["players"][0][3])],
                "ball": None,
            }
        )
        result = kinematics(frames)
        self.assertGreater(result["clipped"]["speed"], 0)
        self.assertGreater(result["clipped"]["accel"], 0)
        # La distribution retenue reste dans le domaine humain.
        self.assertLess(result["metrics"]["speed_mps"]["max"], 10.0)
        self.assertLess(result["metrics"]["accel_mps2"]["max"], 12.0)

    def test_un_mouvement_normal_ne_perd_rien(self) -> None:
        result = kinematics(straight(5.0, 3.0))
        self.assertEqual(result["clipped"]["speed"], 0)
        self.assertEqual(result["clipped"]["accel"], 0)
        self.assertGreater(result["clipped"]["samples"], 50)


if __name__ == "__main__":
    unittest.main()
