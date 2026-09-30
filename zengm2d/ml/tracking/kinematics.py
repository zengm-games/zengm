"""
Metriques cinematiques communes au tracking reel (SportVU) et au moteur zengm2d.

Pourquoi un seul module : comparer nos mouvements aux mouvements reels n'a de sens
que si les deux cotes calculent les memes grandeurs de la meme facon. Deux
implementations divergeraient en silence — c'est deja arrive cette semaine avec un
critere de verification mal specifie.

Schema d'entree commun (`frames`) : liste de frames, chacune
    {
      "t":        secondes de jeu ecoulees (monotone),
      "players":  [(pid, team, x_m, y_m)]  en METRES,
      "ball":     (x_m, y_m) ou None,
    }
- cote reel : pieds -> metres (× 0,3048), 25 Hz natif ;
- cote moteur : deja en metres, 60 ticks/s -> reechantillonne a 25 Hz pour que les
  derivees (vitesses, accelerations) soient comparables.

Les grandeurs produites sont des pourcentiles de distribution, pas des moyennes :
une moyenne de vitesse ne dit rien sur la maniere dont un joueur accelerate puis
freine, et c'est exactement ce qui rend un mouvement lisible ou non.
"""

from __future__ import annotations

import math
from typing import Any, Iterable

FEET_TO_METERS = 0.3048
#: Frequence cible commune (le SportVU est natif a 25 Hz).
TARGET_HZ = 25.0
#: En dessous de cette vitesse, un joueur est considere plante (m/s). Aligne sur
#: `STOP_SPEED` de `render/src/avatar.ts` pour que "arrete" veuille dire la meme
#: chose des deux cotes.
STOP_SPEED_MPS = 0.35
#: Bornes physiques humaines. Un echantillon plus rapide que ~10 m/s ou plus
#: accelere que ~12 m/s^2 n'est pas un joueur : c'est une repositionnement brutal
#: (remise en jeu, placement pour un lancer-franc, separation de corps). On les
#: ecarte des deux cotes de la mesure, et on compte combien : le taux ecarte est
#: lui-meme une information (un moteur qui teleporte souvent n'est pas humain).
MAX_PLAUSIBLE_SPEED_MPS = 10.0
MAX_PLAUSIBLE_ACCEL_MPS2 = 12.0
#: Baseline de derivation, en frames. Une difference finie a 40 ms (25 Hz) sur un
#: flux optique comme SportVU transforme le bruit de position en accelerations de
#: ~20 m/s^2 : le taux d'echantillons « impossibles » mesurait alors le capteur, pas
#: le joueur (1,8 % reel contre 0,8 % moteur — conclusion inverse de la realite).
#: 5 frames = 0,2 s : assez long pour tuer le bruit, assez court pour garder les
#: vrais changements de rythme humains.
DERIV_BASELINE_FRAMES = 5


def _central(values: list[float], baseline: int) -> list[float | None]:
    """Differences centrees : (v[i+b] - v[i-b]) / (t[i+b] - t[i-b]) plus tard."""
    out: list[float | None] = [None] * len(values)
    for i in range(baseline, len(values) - baseline):
        out[i] = values[i + baseline] - values[i - baseline]
    return out


def _series(frames: list[dict[str, Any]]) -> dict[Any, dict[str, list[float]]]:
    """Series temporelles par joueur, dans l'ordre des frames."""
    series: dict[Any, dict[str, list[float]]] = {}
    for frame in frames:
        present = set()
        for pid, team, x, y in frame["players"]:
            entry = series.setdefault(pid, {"t": [], "x": [], "y": [], "team": []})
            entry["t"].append(frame["t"])
            entry["x"].append(x)
            entry["y"].append(y)
            entry["team"].append(team)
            present.add(pid)
        # Un joueur sorti sur une frame : on ne relie pas ses deux segments.
        for pid, entry in series.items():
            if pid not in present and entry["t"] and entry["t"][-1] != frame["t"]:
                entry["t"].append(float("nan"))
                entry["x"].append(float("nan"))
                entry["y"].append(float("nan"))
                entry["team"].append(entry["team"][-1])
    return series


def resample(frames: list[dict[str, Any]], hz: float = TARGET_HZ) -> list[dict[str, Any]]:
    """Re-echantillonne regulierement a `hz` par interpolation lineaire.

    Indispensable : le moteur emet a 60 Hz (ou 7,5 Hz selon le stride choisi) et le
    SportVU a 25 Hz. Deriver une vitesse sur des pas de 40 ms puis sur des pas de
    16 ms donnerait deux echelles differentes, et l'ecart serait une artefact de
    mesure, pas de comportement.
    """
    if len(frames) < 2:
        return []
    step = 1.0 / hz
    t0 = frames[0]["t"]
    t_end = frames[-1]["t"]
    out: list[dict[str, Any]] = []
    index = 0
    t = t0
    while t <= t_end:
        while index + 1 < len(frames) and frames[index + 1]["t"] < t:
            index += 1
        a = frames[index]
        b = frames[min(index + 1, len(frames) - 1)]
        span = b["t"] - a["t"]
        k = 0.0 if span <= 0 else max(0.0, min(1.0, (t - a["t"]) / span))
        by_pid = {p[0]: p for p in a["players"]}
        players: list[tuple[Any, ...]] = []
        for pid, _team, ax, ay in a["players"]:
            other = by_pid.get(pid)
            if other is None:
                continue
            bx, by = other[2], other[3]
            if b is not a:
                mapped = {q[0]: q for q in b["players"]}.get(pid)
                if mapped is None:
                    continue
                bx, by = mapped[2], mapped[3]
            players.append((pid, _team, ax + (bx - ax) * k, ay + (by - ay) * k))
        ball = None
        if a.get("ball") and b.get("ball"):
            ax, ay = a["ball"]
            bx, by = b["ball"]
            ball = (ax + (bx - ax) * k, ay + (by - ay) * k)
        elif a.get("ball"):
            ball = a["ball"]
        out.append({"t": t, "players": players, "ball": ball})
        t += step
    return out


def _percentiles(values: list[float]) -> dict[str, float]:
    if not values:
        return {"p50": 0.0, "p90": 0.0, "p99": 0.0, "max": 0.0, "mean": 0.0}
    ordered = sorted(values)
    n = len(ordered)
    at = lambda q: ordered[min(n - 1, int(q * n))]  # noqa: E731
    return {
        "p50": round(at(0.50), 4),
        "p90": round(at(0.90), 4),
        "p99": round(at(0.99), 4),
        "max": round(ordered[-1], 4),
        "mean": round(sum(ordered) / n, 4),
    }


def _hull_area(points: list[tuple[float, float]]) -> float:
    """Aire de l'enveloppe convexe (m^2) — mesure d'occupation du terrain."""
    if len(points) < 3:
        return 0.0
    pts = sorted(points)
    cross = lambda o, a, b: (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])  # noqa: E731
    lower: list[tuple[float, float]] = []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    upper: list[tuple[float, float]] = []
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    hull = lower[:-1] + upper[:-1]
    area = 0.0
    for i, (x1, y1) in enumerate(hull):
        x2, y2 = hull[(i + 1) % len(hull)]
        area += x1 * y2 - x2 * y1
    return abs(area) / 2.0


def pos_of(pids: list[Any], pos: dict[Any, tuple[float, float]]) -> list[tuple[float, float]]:
    return [pos[pid] for pid in pids if pid in pos]


def kinematics(frames: Iterable[dict[str, Any]]) -> dict[str, Any]:
    """Calcule les distributions cinematiques d'une sequence de frames.

    Retourne des pourcentiles par grandeur, plus quelques scalaires de contexte
    (duree, distance par joueur et par minute de jeu).
    """
    seq = [f for f in frames if f.get("players")]
    if len(seq) < 3:
        return {"frames": len(seq), "seconds": 0.0, "players": 0, "metrics": {}}

    speeds: list[float] = []
    accels: list[float] = []
    decels: list[float] = []
    turn_rates: list[float] = []  # rad/s, joueurs en mouvement seulement
    nn_offense: list[float] = []  # plus proche voisin parmi les attaquants
    nn_defense: list[float] = []
    hull_areas: list[float] = []
    containment: list[float] = []  # defenseur -> attaquant le plus proche
    ball_separation: list[float] = []  # porteur presume -> ballon
    # Echantillons ecartes comme physiquement impossibles (voir MAX_PLAUSIBLE_*) :
    # leur compte est une mesure en soi, pas un detail de nettoyage.
    clipped = {"samples": 0, "speed": 0, "accel": 0}
    distance_by_pid: dict[Any, tuple[float, float]] = {}

    seconds = seq[-1]["t"] - seq[0]["t"]
    for frame in seq:
        t = frame["t"]
        teams = {p[0]: p[1] for p in frame["players"]}
        pos = {p[0]: (p[2], p[3]) for p in frame["players"]}
        by_team: dict[Any, list[Any]] = {}
        for pid, team in teams.items():
            by_team.setdefault(team, []).append(pid)

        ball = frame.get("ball")
        # Le SportVU ne marque pas la possession dans `moments` : on considere que
        # l'equipe la plus proche du ballon est celle qui attaque. Approximation
        # identique des deux cotes de la mesure (le moteur, lui, la connait : on ne
        # la lui demande pas, sinon la comparaison mesurerait nos hypotheses).
        offense_team = None
        if ball:
            offense_team = min(
                by_team.keys(),
                key=lambda team: min(
                    math.hypot(pos[pid][0] - ball[0], pos[pid][1] - ball[1]) for pid in by_team[team]
                ),
            )


        for team, pids in by_team.items():
            points = [pos[pid] for pid in pids]
            for i, (x1, y1) in enumerate(points):
                nearest = min(
                    (math.hypot(x1 - x2, y1 - y2) for j, (x2, y2) in enumerate(points) if j != i),
                    default=None,
                )
                if nearest is not None:
                    (nn_offense if team == offense_team else nn_defense).append(nearest)
            if team == offense_team:
                hull_areas.append(_hull_area(points))
            elif offense_team is not None:
                for x1, y1 in points:
                    containment.append(
                        min(math.hypot(x1 - x2, y1 - y2) for x2, y2 in pos_of(by_team[offense_team], pos))
                    )

        if ball and offense_team is not None and by_team.get(offense_team):
            handler = min(
                by_team[offense_team],
                key=lambda pid: math.hypot(pos[pid][0] - ball[0], pos[pid][1] - ball[1]),
            )
            ball_separation.append(math.hypot(pos[handler][0] - ball[0], pos[handler][1] - ball[1]))

    # --- derivees : differences centrees sur une baseline de 0,2 s --------------
    # Deriver au pas de 40 ms d'un flux optique comme SportVU convertit le bruit de
    # position en accelerations de ~20 m/s^2 : on mesurerait le capteur, pas le
    # joueur (c'est ce qui a donne "1,8 % reel contre 0,8 % moteur", conclusion
    # inverse de la realite). Meme estimateur des deux cotes de la comparaison.
    baseline = DERIV_BASELINE_FRAMES
    for pid, series in _series(seq).items():
        ts, xs, ys = series["t"], series["x"], series["y"]
        count = len(ts)
        vx: list[float | None] = [None] * count
        vy: list[float | None] = [None] * count
        for i in range(baseline, count - baseline):
            span = ts[i + baseline] - ts[i - baseline]
            coords = (xs[i + baseline], xs[i - baseline], ys[i + baseline], ys[i - baseline])
            if span <= 0 or any(math.isnan(value) for value in coords):
                continue
            vx[i] = (xs[i + baseline] - xs[i - baseline]) / span
            vy[i] = (ys[i + baseline] - ys[i - baseline]) / span
        # Norme de la vitesse, elle aussi en difference centreee.
        spd: list[float | None] = [None] * count
        for i in range(baseline, count - baseline):
            if vx[i] is not None and vy[i] is not None:
                spd[i] = math.hypot(vx[i], vy[i])
        travelled = 0.0
        covered_from: float | None = None
        covered_to: float | None = None
        for i in range(baseline, count - baseline):
            if vx[i] is None or vy[i] is None:
                continue
            if covered_from is None:
                covered_from = ts[i]
            covered_to = ts[i + 1]
            speed = math.hypot(vx[i], vy[i])
            # Distance INTEGREE depuis la vitesse lissee : sommer les pas bruts
            # ajouterait le marche aleatoire du bruit a la distance parcourue.
            travelled += speed * max(0.0, ts[i + 1] - ts[i])
            clipped["samples"] += 1
            if speed > MAX_PLAUSIBLE_SPEED_MPS:
                clipped["speed"] += 1
            else:
                speeds.append(speed)
            prev_vx, prev_vy = vx[i - baseline], vy[i - baseline]
            prev_spd = spd[i - baseline]
            if prev_vx is None or prev_vy is None or prev_spd is None:
                continue
            # Le denominateur est l'intervalle ENTRE les deux vitesses comparees
            # (0,2 s), pas la fenetre centree complete (0,4 s) : l'erreur divisait
            # par deux toutes les accelerations et toutes les vitesses angulaires.
            span = ts[i] - ts[i - baseline]
            if span <= 0:
                continue
            # Acceleration tangentielle = derivee de la NORME de la vitesse.
            # Projeter la difference vectorielle creerait une fausse deceleration
            # sur toute trajectoire courbe (~1,6 m/s^2 a 4 m/s et 2 rad/s), ce qui
            # punirait justement les joueurs qui tournent.
            a_long = (speed - prev_spd) / span
            if abs(a_long) > MAX_PLAUSIBLE_ACCEL_MPS2:
                clipped["accel"] += 1
            else:
                accels.append(max(0.0, a_long))
                decels.append(max(0.0, -a_long))
            if speed > STOP_SPEED_MPS and math.hypot(prev_vx, prev_vy) > STOP_SPEED_MPS:
                delta = abs(
                    (math.atan2(vy[i], vx[i]) - math.atan2(prev_vy, prev_vx) + math.pi)
                    % (2 * math.pi)
                    - math.pi
                )
                turn_rates.append(delta / span)
        # Distance par minute ramenee a la DUREE REELLEMENT COUVERTE par
        # l'estimateur : la difference centreee sacrifie `baseline` frames a chaque
        # bord, et cette perte n'est pas la meme sur une possession de 24 s (reel)
        # et de 14 s (moteur). Sans cette normalisation, on comparait des bords.
        window = (covered_to - covered_from) if covered_from is not None and covered_to else 0.0
        distance_by_pid[pid] = (travelled, window)

    per_player_minutes = [
        (travelled / window) * 60.0
        for travelled, window in distance_by_pid.values()
        if window > 1.0
    ]
    metrics = {
        "speed_mps": _percentiles(speeds),
        "accel_mps2": _percentiles(accels),
        "decel_mps2": _percentiles(decels),
        "turn_rate_radps": _percentiles(turn_rates),
        "nearest_teammate_m": _percentiles(nn_offense),
        "nearest_teammate_defense_m": _percentiles(nn_defense),
        "offense_hull_area_m2": _percentiles(hull_areas),
        "containment_m": _percentiles(containment),
        "ball_handler_separation_m": _percentiles(ball_separation),
        "distance_per_minute_m": _percentiles(per_player_minutes),
    }
    return {
        "frames": len(seq),
        "seconds": round(seconds, 2),
        "players": len(distance_by_pid),
        "clipped": clipped,
        "metrics": metrics,
    }
