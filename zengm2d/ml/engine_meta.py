"""Metadnees du moteur lues a la source (features.ts), pas recopiees ici.

Le schema de features est une propriete du moteur : `engine/src/features.ts` en
est la seule verite. Les scripts d'entrainement et d'export consommaient des
litteraux « v1 » / « 134 » recopies, qui ont survecu au passage du moteur en
`feature-schema.v2` — manifestes et poids se sont thus retrouves etiquetes v1
alors qu'ils portaient 134 valeurs.
"""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FEATURES_TS = ROOT / "engine" / "src" / "features.ts"


def _string_constant(source: str, name: str) -> str:
    for line in source.splitlines():
        if f"export const {name}" in line and "=" in line:
            return line.split("=", 1)[1].strip().strip('";,')
    raise RuntimeError(f"{name} introuvable dans {FEATURES_TS}")


def _int_constant(source: str, name: str) -> int:
    return int(_string_constant(source, name))


def feature_schema() -> str:
    """Identifiant du schema courant (`zengm2d.feature-schema.vN`)."""
    return _string_constant(FEATURES_TS.read_text(encoding="utf-8"), "FEATURE_SCHEMA")


def feature_count() -> int:
    """Largeur reelle du vecteur de features (10 x joueur + contexte)."""
    source = FEATURES_TS.read_text(encoding="utf-8")
    players = _int_constant(source, "PLAYER_FEATURE_COUNT")
    context = _int_constant(source, "CONTEXT_FEATURE_COUNT")
    return 10 * players + context


def action_count() -> int:
    return len(action_names())


def action_names() -> list[str]:
    """Les 13 actions du moteur, dans l'ordre des indices d'action.

    Un script qui equilibre des classes a besoin des NOMS : un index recopie a la
    main deplacerait l'equilibrage au premier ajout d'action, exactement comme le
    schema de features recopie l'avait fait.
    """
    source = FEATURES_TS.read_text(encoding="utf-8")
    start = source.index("export const ACTIONS")
    block = source[start : source.index("];", start)]
    return [name for name in re.findall(r'"([A-Z0-9_]+)"', block)]
