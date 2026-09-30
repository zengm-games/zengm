"""
Contrat d'entree/sortie de l'adaptateur GM (laya-mlx) — spec GM.

Deux objets, versionnes et valides automatiquement :
  - FranchiseContext : etat de la franchise (effectif, finances, calendrier, regles)
  - GmDecision      : action choisie, contrainte par un ensemble de choix fermes

Toute sortie malformee est rejetee (`InvalidDecisionError`) : le moteur de jeu ne
recoit jamais une decision invalide.
"""
from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from typing import Any

CONTEXT_SCHEMA = "zengm2d.gm-context.v1"
DECISION_SCHEMA = "zengm2d.gm-decision.v1"
ADAPTER_VERSION = "laya-gm-adapter-1.0.0"

# Questions fermees posees au modele : chaque reponse doit appartenir a `criteria`.
DECISION_FIELDS: dict[str, list[str]] = {
    "strategy": ["contend", "retool", "rebuild"],
    "trade_focus": ["star", "depth", "picks", "none"],
    "cap_move": ["extend_core", "clear_space", "stand_pat"],
    "rotation": ["win_now", "develop_youth"],
}

FIELD_LABELS: dict[str, str] = {
    "strategy": "What is the franchise strategy for the rest of the season?",
    "trade_focus": "What should the front office prioritize on the trade market?",
    "cap_move": "What is the right salary cap move right now?",
    "rotation": "How should the rotation be managed?",
}


class InvalidDecisionError(ValueError):
    """Sortie de modele rejetee : champ manquant, valeur hors choix, mauvais type."""


@dataclass
class FranchiseContext:
    team_id: int
    abbrev: str
    wins: int
    losses: int
    games_left: int
    cap_space: float
    payroll: float
    luxury_tax_line: float
    avg_age: float
    core_age: float
    star_ovr: float
    roster_size: int
    injured_count: int
    draft_picks_next: int
    phase: str = "regular"
    seed: int = 0
    extra: dict[str, Any] = field(default_factory=dict)

    @property
    def win_pct(self) -> float:
        played = self.wins + self.losses
        return self.wins / played if played else 0.5

    def to_dict(self) -> dict[str, Any]:
        return {
            "schema": CONTEXT_SCHEMA,
            "teamId": self.team_id,
            "abbrev": self.abbrev,
            "record": {"wins": self.wins, "losses": self.losses},
            "winPct": round(self.win_pct, 4),
            "gamesLeft": self.games_left,
            "finances": {
                "capSpace": round(self.cap_space, 1),
                "payroll": round(self.payroll, 1),
                "luxuryTaxLine": round(self.luxury_tax_line, 1),
                "overTax": self.payroll > self.luxury_tax_line,
            },
            "roster": {
                "size": self.roster_size,
                "avgAge": round(self.avg_age, 1),
                "coreAge": round(self.core_age, 1),
                "starOvr": round(self.star_ovr, 1),
                "injuredCount": self.injured_count,
                "draftPicksNext": self.draft_picks_next,
            },
            "phase": self.phase,
            "seed": self.seed,
        }

    def context_hash(self) -> str:
        payload = json.dumps(self.to_dict(), sort_keys=True, separators=(",", ":"))
        return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:16]

    def to_prompt_text(self) -> str:
        """Rendu textuel compact : c'est l'entree du modele (laya-mlx)."""
        over = "over the luxury tax line" if self.payroll > self.luxury_tax_line else "under the luxury tax line"
        return (
            f"Franchise {self.abbrev}: {self.wins}-{self.losses} "
            f"({self.win_pct * 100:.0f}% wins), {self.games_left} games left in the {self.phase} phase. "
            f"Payroll {self.payroll:.0f} vs cap space {self.cap_space:.0f}, {over}. "
            f"Roster of {self.roster_size} players, average age {self.avg_age:.1f} "
            f"(core {self.core_age:.1f}), best player rating {self.star_ovr:.0f}. "
            f"{self.injured_count} players injured. {self.draft_picks_next} future first-round picks owned."
        )


@dataclass
class GmDecision:
    strategy: str
    trade_focus: str
    cap_move: str
    rotation: str
    source: str  # "laya" | "rules" | "fallback" | "guarded"
    latency_ms: float = 0.0
    note: str = ""
    confidences: dict[str, float] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "schema": DECISION_SCHEMA,
            "adapterVersion": ADAPTER_VERSION,
            "decision": {
                "strategy": self.strategy,
                "tradeFocus": self.trade_focus,
                "capMove": self.cap_move,
                "rotation": self.rotation,
            },
            "source": self.source,
            "latencyMs": round(self.latency_ms, 2),
            "note": self.note,
            "confidences": {k: round(v, 4) for k, v in self.confidences.items()},
        }


def validate_context(raw: Any) -> FranchiseContext:
    """Valide un etat de franchise (entree du moteur de jeu)."""
    if not isinstance(raw, dict):
        raise InvalidDecisionError("Contexte invalide : objet JSON attendu.")
    required = ["teamId", "abbrev", "wins", "losses"]
    missing = [key for key in required if key not in raw]
    if missing:
        raise InvalidDecisionError(f"Contexte incomplet : {', '.join(missing)}.")
    for key in ("wins", "losses", "gamesLeft", "rosterSize", "injuredCount"):
        value = raw.get(key, 0)
        if not isinstance(value, (int, float)) or value < 0:
            raise InvalidDecisionError(f"Contexte invalide : {key}={value!r} (entier positif attendu).")
    roster = raw.get("roster", {}) if isinstance(raw.get("roster"), dict) else {}
    finances = raw.get("finances", {}) if isinstance(raw.get("finances"), dict) else {}
    record = raw.get("record", {}) if isinstance(raw.get("record"), dict) else {}
    return FranchiseContext(
        team_id=int(raw["teamId"]),
        abbrev=str(raw["abbrev"]),
        wins=int(raw.get("wins", record.get("wins", 0))),
        losses=int(raw.get("losses", record.get("losses", 0))),
        games_left=int(raw.get("gamesLeft", 0)),
        cap_space=float(finances.get("capSpace", raw.get("capSpace", 0.0))),
        payroll=float(finances.get("payroll", raw.get("payroll", 0.0))),
        luxury_tax_line=float(finances.get("luxuryTaxLine", raw.get("luxuryTaxLine", 0.0))),
        avg_age=float(roster.get("avgAge", raw.get("avgAge", 26.0))),
        core_age=float(roster.get("coreAge", raw.get("coreAge", 27.0))),
        star_ovr=float(roster.get("starOvr", raw.get("starOvr", 60.0))),
        roster_size=int(roster.get("size", raw.get("rosterSize", 0))),
        injured_count=int(roster.get("injuredCount", raw.get("injuredCount", 0))),
        draft_picks_next=int(roster.get("draftPicksNext", raw.get("draftPicksNext", 0))),
        phase=str(raw.get("phase", "regular")),
        seed=int(raw.get("seed", 0)),
    )


def extract_answer(answer: Any) -> tuple[str | None, float | None]:
    """Normalise une reponse de modele.

    laya-mlx renvoie un objet riche par question :
        {"choice": "contend", "confidence": 0.91, "probabilities": {...}}
    Le contrat accepte aussi une chaine simple (backend regles, modeles tiers).
    """
    if isinstance(answer, str):
        return answer, None
    if isinstance(answer, dict):
        for key in ("choice", "value", "answer", "label"):
            value = answer.get(key)
            if isinstance(value, str):
                confidence = answer.get("confidence")
                return value, float(confidence) if isinstance(confidence, (int, float)) else None
    return None, None


def validate_decision(raw: Any) -> GmDecision:
    """Valide la sortie brute du modele : rejette proprement toute malformation."""
    if not isinstance(raw, dict):
        raise InvalidDecisionError("Sortie invalide : objet JSON attendu.")
    answers = raw.get("answers", raw)
    if not isinstance(answers, dict):
        raise InvalidDecisionError("Sortie invalide : `answers` doit etre un objet.")
    values: dict[str, str] = {}
    confidences: dict[str, float] = {}
    for field_name, criteria in DECISION_FIELDS.items():
        key = field_name
        if key not in answers:
            # tolere la casse camelCase renvoyee par certains modeles
            camel = "".join(part.capitalize() if i else part for i, part in enumerate(key.split("_")))
            key = camel if camel in answers else key
        if key not in answers:
            raise InvalidDecisionError(f"Sortie invalide : champ `{field_name}` manquant.")
        # laya renvoie {"choice": "...", "confidence": ...} ; les regles renvoient "..."
        extracted, confidence = extract_answer(answers[key])
        if extracted is None:
            raise InvalidDecisionError(f"Sortie invalide : reponse illisible pour `{field_name}`.")
        value = extracted.strip().lower()
        if value not in criteria:
            raise InvalidDecisionError(
                f"Sortie invalide : `{field_name}={value}` hors des choix autorises {criteria}."
            )
        values[field_name] = value
        if confidence is not None:
            confidences[field_name] = confidence
    return GmDecision(
        strategy=values["strategy"],
        trade_focus=values["trade_focus"],
        cap_move=values["cap_move"],
        rotation=values["rotation"],
        source=str(raw.get("source", "laya")),
        latency_ms=float(raw.get("latencyMs", 0.0) or 0.0),
        note=str(raw.get("note", "")),
        confidences=confidences,
    )
