#!/usr/bin/env python3
"""
Ingenierie du referentiel cinematique : matching reel (SportVU) vs moteur zengm2d.

    # 1) cote reel : telecharge un echantillon, agrege, supprime les extraits
    .venv/bin/python tracking/ingest.py real --games 12 --out ../reports/kinematique-reel.json

    # 2) cote moteur : dumps de trajectoire produits par
    #    `node cli.ts simulate --games 1 --trajectory full --trajectory-out /tmp/eng-<i>.json`
    .venv/bin/python tracking/ingest.py engine --glob "/tmp/eng-*.json" --out ../reports/kinematique-moteur.json

    # 3) comparatif
    .venv/bin/python tracking/ingest.py compare \
        --real ../reports/kinematique-reel.json --engine ../reports/kinematique-moteur.json \
        --out ../reports/kinematique-reelle-vs-moteur.json

Pourquoi agreger par match puis combiner les pourcentiles (et non pooler 67 M
d'echantillons) : la memoire. Chaque match donne ses propres pourcentiles, et le
referentiel retient la mediane inter-matchs plus son etalement — ce qui dit aussi
si un match isolé tire tout. La methode est ecrite dans le rapport.

Le disque est la contrainte reelle : un .7z de 6 Mo se decompresse en ~104 Mo de
JSON, et 636 matchs feraient ~66 Go. On extrait, on agree, on supprime.
"""
from __future__ import annotations

import argparse
import json
import statistics
import sys
import urllib.request
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from tracking.kinematics import FEET_TO_METERS, kinematics, resample  # noqa: E402

ARCHIVE_URL = (
    "https://github.com/linouk23/NBA-Player-Movements/raw/master/"
    "data/2016.NBA.Raw.SportVU.Game.Logs/{name}"
)
LISTING_API = (
    "https://api.github.com/repos/linouk23/NBA-Player-Movements/contents/"
    "data/2016.NBA.Raw.SportVU.Game.Logs"
)
CACHE = Path(__file__).resolve().parents[1] / "data" / "tracking"
METRIC_ORDER = [
    "speed_mps",
    "accel_mps2",
    "decel_mps2",
    "turn_rate_radps",
    "distance_per_minute_m",
    "nearest_teammate_m",
    "offense_hull_area_m2",
    "containment_m",
    "ball_handler_separation_m",
]


def _percentile_combination(per_game: list[dict[str, Any]]) -> dict[str, Any]:
    """Mediane inter-matchs de chaque pourcentile, + l'etalement min/max."""
    out: dict[str, Any] = {}
    for metric in METRIC_ORDER:
        columns: dict[str, list[float]] = {}
        for game in per_game:
            values = game.get("metrics", {}).get(metric)
            if not values:
                continue
            for key, value in values.items():
                columns.setdefault(key, []).append(value)
        if not columns:
            continue
        out[metric] = {
            key: {
                "median": round(statistics.median(vals), 4),
                "min": round(min(vals), 4),
                "max": round(max(vals), 4),
            }
            for key, vals in columns.items()
        }
    return out


def _clipped_totals(per_event: list[dict[str, Any]]) -> dict[str, Any]:
    """Taux d'echantillons ecartes comme impossibles — une mesure en soi."""
    samples = sum(e.get("clipped", {}).get("samples", 0) for e in per_event)
    speed = sum(e.get("clipped", {}).get("speed", 0) for e in per_event)
    accel = sum(e.get("clipped", {}).get("accel", 0) for e in per_event)
    return {
        "samples": samples,
        "speed": speed,
        "accel": accel,
        "speedPct": round(100.0 * speed / max(1, samples), 4),
        "accelPct": round(100.0 * accel / max(1, samples), 4),
    }


def real_frames(event: dict[str, Any]) -> list[dict[str, Any]]:
    """Un evenement SportVU -> frames du schema commun, en metres."""
    frames: list[dict[str, Any]] = []
    moments = event.get("moments") or []
    if not moments:
        return frames
    t0 = moments[0][1]
    for moment in moments:
        timestamp, coords = moment[1], moment[5]
        players: list[tuple[Any, ...]] = []
        ball: tuple[float, float] | None = None
        for entry in coords:
            team_id, player_id, x, y = entry[0], entry[1], entry[2], entry[3]
            if team_id == -1:  # le ballon
                ball = (x * FEET_TO_METERS, y * FEET_TO_METERS)
                continue
            players.append((player_id, team_id, x * FEET_TO_METERS, y * FEET_TO_METERS))
        frames.append({"t": (timestamp - t0) / 1000.0, "players": players, "ball": ball})
    return frames


def fetch(url: str, timeout: int = 600, attempts: int = 4) -> bytes:
    """Telecharge avec reprise : un reseau qui lache ne doit pas perdre 6 minutes de travail."""
    import time

    last_error: Exception | None = None
    for attempt in range(attempts):
        try:
            with urllib.request.urlopen(url, timeout=timeout) as response:
                return response.read()
        except Exception as error:  # urlopen leve des erreurs de types tres varies
            last_error = error
            wait = 2.0 ** attempt
            print(f"    tentative {attempt + 1}/{attempts} echouee ({type(error).__name__}), reprise dans {wait:.0f} s")
            time.sleep(wait)
    raise RuntimeError(f"echec definitif de telechargement : {url} ({last_error})")


def command_real(args: argparse.Namespace) -> int:
    import py7zr  # importe ici : only needed for the real side

    CACHE.mkdir(parents=True, exist_ok=True)
    listing = json.loads(fetch(LISTING_API, timeout=120).decode())
    names = [entry["name"] for entry in listing if entry["name"].endswith(".7z")]
    names.sort()
    # Echantillon reparti sur la saison (pas les N premiers = debut d'octobre).
    stride = max(1, len(names) // args.games)
    chosen = names[::stride][: args.games]
    print(f"{len(names)} matchs disponibles, echantillon de {len(chosen)} retenus")

    per_event: list[dict[str, Any]] = []
    skipped: list[str] = []
    for position, name in enumerate(chosen, start=1):
        archive = CACHE / name
        extracted_dir = CACHE / (name + ".d")
        try:
            if not archive.exists():
                archive.parent.mkdir(parents=True, exist_ok=True)
                archive.write_bytes(fetch(ARCHIVE_URL.format(name=name)))
            with py7zr.SevenZipFile(archive) as bundle:
                bundle.extractall(extracted_dir)
            jsons = list(extracted_dir.rglob("*.json"))
            if not jsons:
                print(f"  {name}: aucun JSON, ignore")
                skipped.append(name)
                continue
            game = json.loads(jsons[0].read_text())
            # Un evenement = une possession, et ses moments ont leur propre horloge :
            # on agree PAR POSSESSION. Concatener les evenements d'un match calculerait
            # des vitesses entre la fin d'une possession et le debut de la suivante —
            # des sauts artefactuels qui gonfleraient vitesse et acceleration.
            events = 0
            for event in game.get("events", []):
                frames = real_frames(event)
                if len(frames) < 50:  # moins de 2 s a 25 Hz : pas exploitable
                    continue
                events += 1
                metrics = kinematics(frames)
                metrics["game"] = name
                per_event.append(metrics)
            print(f"  [{position}/{len(chosen)}] {name}: {events} possessions retenues")
        except Exception as error:
            # Un match illisible ou un reseau obstine ne doit pas couter les onze
            # autres : on le signale dans le rapport, on continue.
            print(f"  [{position}/{len(chosen)}] {name}: IGNORE ({type(error).__name__}: {error})")
            skipped.append(name)
        finally:
            # Disque : on ne garde ni l'archive ni l'extrait (104 Mo par match).
            if extracted_dir.exists():
                for leftover in sorted(extracted_dir.rglob("*"), reverse=True):
                    if leftover.is_file():
                        leftover.unlink()
                extracted_dir.rmdir()
            if archive.exists() and not args.keep_archives:
                archive.unlink()

    report = {
        "schema": "zengm2d.kinematics.v1",
        "side": "real",
        "source": "SportVU 2015-16 (github linouk23/NBA-Player-Movements)",
        "method": (
            "pourcentiles calcules PAR POSSESSION (un evenement SportVU), puis "
            "mediane inter-possessions de chaque pourcentile, etalement min/max "
            "conserve. Les possessions de moins de 2 s sont exclues."
        ),
        "games": len(chosen) - len(skipped),
        "skipped": skipped,
        "possessions": len(per_event),
        "seconds": round(sum(g["seconds"] for g in per_event), 1),
        "frames": sum(g["frames"] for g in per_event),
        "metrics": _percentile_combination(per_event),
        "clipped": _clipped_totals(per_event),
        "perGame": [
            {"game": name, "possessions": sum(1 for e in per_event if e["game"] == name)}
            for name in chosen
        ],
    }
    Path(args.out).write_text(json.dumps(report, indent=2) + "\n")
    print(f"ecrit : {args.out}")
    return 0


def engine_possessions(frames: list[dict[str, Any]]) -> list[list[dict[str, Any]]]:
    """Decoupe une trajectoire du moteur en possessions.

    Meme unite d'analyse que le cote reel (l'evenement SportVU est une possession) :
    comparer des distributions construites sur des fenetres differentes ne dirait
    rien de la maniere dont les joueurs bougent.
    """
    segments: list[list[dict[str, Any]]] = []
    current: list[dict[str, Any]] = []
    previous_key: tuple[Any, int] | None = None
    for frame in frames:
        key = (frame.get("possession"), 1 if (frame.get("shotClock") or 0) > 24 else 0)
        if previous_key is not None and key != previous_key:
            if current:
                segments.append(current)
            current = []
        current.append(frame)
        previous_key = key
    if current:
        segments.append(current)
    return segments


def engine_frames(path: Path) -> list[dict[str, Any]]:
    """Une trajectoire du moteur -> schema commun (deja en metres, 60 ticks/s)."""
    frames_raw = json.loads(path.read_text())
    frames: list[dict[str, Any]] = []
    for frame in frames_raw:
        players = [(p["pid"], p["team"], p["x"], p["y"]) for p in frame["players"]]
        ball = frame.get("ball")
        frames.append(
            {
                "t": frame["tick"] / 60.0,
                "players": players,
                "ball": (ball["x"], ball["y"]) if ball else None,
                # Conserve pour le decoupage en possessions (retire avant la mesure).
                "possession": frame.get("possession"),
                "shotClock": frame.get("shotClock"),
            }
        )
    return frames


def command_engine(args: argparse.Namespace) -> int:
    pattern = Path(args.glob)
    paths = sorted(pattern.parent.glob(pattern.name))
    if not paths:
        print(f"aucun fichier pour {args.glob}")
        return 1
    per_event: list[dict[str, Any]] = []
    for path in paths:
        segments = engine_possessions(engine_frames(path))
        kept = 0
        for segment in segments:
            if len(segment) < 50:  # < 2 s a 25 Hz : meme filtre que le cote reel
                continue
            kept += 1
            metrics = kinematics(resample(segment, 25.0))
            metrics["game"] = path.name
            per_event.append(metrics)
        print(f"  {path.name}: {kept} possessions retenues sur {len(segments)}")
    report = {
        "schema": "zengm2d.kinematics.v1",
        "side": "engine",
        "source": "moteur zengm2d (trajectoires `cli.ts simulate --trajectory …`)",
        "method": (
            "decoupage en possessions (changement de possession ou reset du shot "
            "clock), reechantillonnage a 25 Hz, pourcentiles par possession puis "
            "mediane inter-possessions — meme unite et meme filtre que le cote reel"
        ),
        "games": len(paths),
        "possessions": len(per_event),
        "seconds": round(sum(g["seconds"] for g in per_event), 1),
        "frames": sum(g["frames"] for g in per_event),
        "metrics": _percentile_combination(per_event),
        "clipped": _clipped_totals(per_event),
    }
    Path(args.out).write_text(json.dumps(report, indent=2) + "\n")
    print(f"ecrit : {args.out}")
    return 0


def command_compare(args: argparse.Namespace) -> int:
    real = json.loads(Path(args.real).read_text())
    engine = json.loads(Path(args.engine).read_text())
    rows: list[dict[str, Any]] = []
    for metric in METRIC_ORDER:
        left = real["metrics"].get(metric)
        right = engine["metrics"].get(metric)
        if not left or not right:
            continue
        for key in ("p50", "p90", "p99", "max"):
            r_value = left[key]["median"]
            e_value = right[key]["median"]
            delta = e_value - r_value
            ratio = (e_value / r_value) if r_value else 0.0
            rows.append(
                {
                    "metric": metric,
                    "quantile": key,
                    "reel": round(r_value, 3),
                    "moteur": round(e_value, 3),
                    "ecart": round(delta, 3),
                    "rapport": round(ratio, 3),
                }
            )
    report = {
        "schema": "zengm2d.kinematics-compare.v1",
        "real": {"games": real["games"], "seconds": real["seconds"], "source": real["source"]},
        "engine": {"games": engine["games"], "seconds": engine["seconds"], "source": engine["source"]},
        "method": real["method"],
        "clipped": {"reel": real.get("clipped"), "moteur": engine.get("clipped")},
        "rows": rows,
    }
    Path(args.out).write_text(json.dumps(report, indent=2) + "\n")
    print(f"{'grandeur':32}{'quantile':9}{'reel':>9}{'moteur':>9}{'rapport':>9}")
    for row in rows:
        flag = "" if 0.75 <= row["rapport"] <= 1.33 else "  <-- ecart"
        print(
            f"{row['metric']:32}{row['quantile']:9}"
            f"{row['reel']:9.2f}{row['moteur']:9.2f}{row['rapport']:9.2f}{flag}"
        )
    print(f"ecrit : {args.out}")
    return 0


# Porte cinematique : ce que le mouvement doit rester, exprime en bandes. Deux
# natures de clauses, parce que tout n'est pas encore a portee de la reference :
#   ("ratio", lo, hi)  rapport moteur/reel encadre (la grandeur est calee) ;
#   ("min", valeur) / ("max", valeur)  plancher ou plafond absolu en m, m/s, ...
# Les valeurs figees viennent de la mesure du moteur 1.3.0 sur 6 matchs
# (`reports/kinematique-reelle-vs-moteur.md`, 2026-09-25). Une clause "min" sur
# une grandeur encore hors d'echelle n'affirme aucun realisme : elle rend visible
# la regression. Sortie rouge = lire l'ecart et decider, jamais elargir la bande.
GATE: dict[tuple[str, str], tuple[Any, ...]] = {
    # Deplacement : ce qui se voit a l'oeil comme « appuis impossibles ».
    ("speed_mps", "p90"): ("ratio", 0.85, 1.2),
    ("accel_mps2", "p90"): ("ratio", 0.7, 1.3),
    ("accel_mps2", "p99"): ("ratio", 0.7, 1.3),
    ("decel_mps2", "p90"): ("ratio", 0.6, 1.3),
    ("turn_rate_radps", "p50"): ("ratio", 0.7, 1.3),
    ("turn_rate_radps", "p90"): ("ratio", 0.7, 1.3),
    # Garde : l'homme est presse sans etre colle.
    ("containment_m", "p50"): ("ratio", 0.85, 1.25),
    ("containment_m", "p90"): ("ratio", 0.85, 1.25),
    # Charge de travail par joueur.
    ("distance_per_minute_m", "p50"): ("ratio", 0.9, 1.12),
    ("distance_per_minute_m", "p90"): ("ratio", 0.9, 1.12),
    # Grandeurs encore hors d'echelle : plafonds et planchers mesures.
    ("offense_hull_area_m2", "p50"): ("min", 23.9),
    ("nearest_teammate_m", "p50"): ("min", 2.54),
    ("speed_mps", "p50"): ("min", 0.95),
    ("decel_mps2", "p99"): ("max", 6.8),
    ("turn_rate_radps", "p99"): ("max", 8.3),
}


def gate_rows(real: dict[str, Any], engine: dict[str, Any]) -> list[dict[str, Any]]:
    """Evalue chaque clause de GATE ; `ok=False` quand la bande est franchie."""
    rows: list[dict[str, Any]] = []
    for (metric, key), clause in GATE.items():
        left = real["metrics"].get(metric)
        right = engine["metrics"].get(metric)
        if not left or not right:
            rows.append({"metric": metric, "quantile": key, "clause": clause[0], "ok": False,
                         "detail": "grandeur absente du rapport"})
            continue
        r_value = left[key]["median"]
        e_value = right[key]["median"]
        if clause[0] == "ratio":
            ratio = (e_value / r_value) if r_value else 0.0
            ok = clause[1] <= ratio <= clause[2]
            detail = f"moteur {e_value:.2f} / reel {r_value:.2f} = {ratio:.2f}"
        else:
            ok = e_value >= clause[1] if clause[0] == "min" else e_value <= clause[1]
            detail = f"moteur {e_value:.2f}, {'plancher' if clause[0] == 'min' else 'plafond'} {clause[1]}"
        rows.append({"metric": metric, "quantile": key, "clause": clause[0], "ok": ok, "detail": detail})
    return rows


def command_gate(args: argparse.Namespace) -> int:
    real = json.loads(Path(args.real).read_text())
    engine = json.loads(Path(args.engine).read_text())
    rows = gate_rows(real, engine)
    failures = [row for row in rows if not row["ok"]]
    for row in rows:
        print(f"{'OK  ' if row['ok'] else 'ROUGE'} {row['metric']:32}{row['quantile']:5} {row['detail']}")
    print(f"porte cinematique : {len(rows) - len(failures)}/{len(rows)} clauses OK")
    return 1 if failures else 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)

    real = sub.add_parser("real", help="agréger le tracking réel (SportVU)")
    real.add_argument("--games", type=int, default=12)
    real.add_argument("--out", default="reports/kinematique-reel.json")
    real.add_argument("--keep-archives", action="store_true")
    real.set_defaults(func=command_real)

    engine = sub.add_parser("engine", help="agréger des trajectoires du moteur")
    engine.add_argument("--glob", default="/tmp/eng-*.json")
    engine.add_argument("--out", default="reports/kinematique-moteur.json")
    engine.set_defaults(func=command_engine)

    compare = sub.add_parser("compare", help="comparer les deux agregats")
    compare.add_argument("--real", required=True)
    compare.add_argument("--engine", required=True)
    compare.add_argument("--out", default="../reports/kinematique-reelle-vs-moteur.json")
    compare.set_defaults(func=command_compare)

    gate_parser = sub.add_parser("gate", help="verifier la porte cinematique")
    gate_parser.add_argument("--real", required=True)
    gate_parser.add_argument("--engine", required=True)
    gate_parser.set_defaults(func=command_gate)

    args = parser.parse_args()
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
