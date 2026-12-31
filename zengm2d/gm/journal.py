"""
Journal persistant des decisions GM (spec GM) : une ligne JSON par decision.

Chaque entree conserve l'horodatage, le contexte (et son empreinte), la decision
retenue, les versions du modele et de l'adaptateur, et le resultat observe.
Le journal est consultable apres la session (`read_journal`).
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

DEFAULT_JOURNAL = Path(__file__).resolve().parent / "data" / "gm-decisions.jsonl"


def append_decision(
    ctx: dict[str, Any],
    decision: dict[str, Any],
    model_version: str,
    adapter_version: str,
    outcome: str = "pending",
    journal_path: Path | None = None,
) -> Path:
    path = journal_path or DEFAULT_JOURNAL
    path.parent.mkdir(parents=True, exist_ok=True)
    entry = {
        "schema": "zengm2d.gm-journal.v1",
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "contextHash": _hash(ctx),
        "context": ctx,
        "decision": decision,
        "versions": {"model": model_version, "adapter": adapter_version},
        "outcome": outcome,
    }
    with path.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(entry, ensure_ascii=False) + "\n")
    return path


def _hash(ctx: dict[str, Any]) -> str:
    import hashlib

    payload = json.dumps(ctx, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(payload).hexdigest()[:16]


def read_journal(journal_path: Path | None = None, limit: int | None = None) -> list[dict[str, Any]]:
    path = journal_path or DEFAULT_JOURNAL
    if not path.exists():
        return []
    entries: list[dict[str, Any]] = []
    with path.open(encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if line:
                entries.append(json.loads(line))
    return entries[-limit:] if limit else entries
