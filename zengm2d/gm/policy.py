"""
Adaptateur GM (laya-mlx) — coeur du cadre « GM intelligents ».

Flux : etat de franchise -> contexte textuel type -> modele -> decision validee
-> journal -> application par le moteur de jeu.

Garde-fous (spec GM) :
  - **timeout** : au-dela de `timeout_s`, on bascule sur les regles ;
  - **modele indisponible / memoire insuffisante** : repli immediat et trace ;
  - **sortie invalide** : rejetee et remplacee par la decision des regles ;
  - **reproductibilite** : graine fixee, versions figees.
"""
from __future__ import annotations

import importlib
import time
from dataclasses import dataclass
from typing import Any, Callable

from contract import (
    ADAPTER_VERSION,
    DECISION_FIELDS,
    FIELD_LABELS,
    FranchiseContext,
    GmDecision,
    InvalidDecisionError,
    validate_decision,
)
from journal import append_decision
from rules import business_violations, rules_decision

DEFAULT_MODEL = "aac6fef/laya-multilingual-mlx"


# Instructions de decision : le contexte est traduit en regles interpretables,
# sinon le modele repond la meme chose quel que soit l'etat de la franchise.
DECISION_INSTRUCTIONS: dict[str, str] = {
    "strategy": (
        "Strategie de la franchise. Choisir 'contend' si winPct >= 0.55 et que l'equipe peut viser le titre ; "
        "'rebuild' si winPct <= 0.40 ou effectif tres jeune sans resultats ; "
        "'retool' dans les cas intermediaires ou si coreAge >= 30 malgre de bons resultats."
    ),
    "trade_focus": (
        "Joueur a rechercher en priorite. 'star' si proche du titre et il manque une vedette ; "
        "'depth' si effectif court ou decime (injuredCount >= 3) ; "
        "'picks' si reconstruction ou draftPicksNext <= 1 ; 'none' si aucun besoin."
    ),
    "cap_move": (
        "Gestion du plafond. 'extend_core' si l'equipe gagne, coreAge <= 30 et sous la taxe ; "
        "'clear_space' si au-dessus de la taxe ou equipe perdante ; 'stand_pat' si situation saine."
    ),
    "rotation": (
        "Temps de jeu. 'win_now' faire jouer les meilleurs si winPct >= 0.50 ; "
        "'develop_youth' si effectif decime, blesses nombreux ou saison perdue."
    ),
}


@dataclass


class GmPolicyConfig:
    backend: str = "auto"  # "auto" | "laya" | "rules"
    model: str = DEFAULT_MODEL
    timeout_s: float = 1.0
    seed: int = 20260921
    journal: bool = True


class GmPolicy:
    """Politique de decision d'un GM, avec repli systematique."""

    def __init__(self, config: GmPolicyConfig | None = None) -> None:
        self.config = config or GmPolicyConfig()
        self.model_version = "rules-only"
        self._agent: Any = None
        self._load_error: str | None = None
        if self.config.backend in ("auto", "laya"):
            self._agent = self._load_agent()

    # ------------------------------------------------------------------ chargement
    def _load_agent(self) -> Any:
        try:
            laya = importlib.import_module("laya_mlx")
        except ImportError as error:
            self._load_error = f"laya_mlx indisponible ({error})"
            return None
        try:
            agent = laya.load(self.config.model)
            self.model_version = self.config.model
            return agent
        except Exception as error:  # modele absent, memoire insuffisante, reseau…
            self._load_error = f"chargement du modele impossible ({error})"
            return None

    @property
    def backend(self) -> str:
        return "laya" if self._agent is not None else "rules"

    @property
    def agent(self) -> Any:
        """Agent laya charge (None si repli regles). Expose pour le batch serve."""
        return self._agent

    @property
    def load_error(self) -> str | None:
        return self._load_error

    # ------------------------------------------------------------------ decision
    def ask_laya(self, ctx: FranchiseContext) -> dict[str, Any]:
        """Interroge le modele (questions fermees). Leve en cas d'echec."""
        if self._agent is None:
            raise RuntimeError(self._load_error or "modele indisponible")
        questions = {
            name: {
                "type": "choice",
                "instructions": DECISION_INSTRUCTIONS.get(name, FIELD_LABELS[name]),
                "criteria": criteria,
            }
            for name, criteria in DECISION_FIELDS.items()
        }
        started = time.perf_counter()
        result = self._agent.predict(ctx.to_prompt_text(), questions)
        elapsed_ms = (time.perf_counter() - started) * 1000.0
        if elapsed_ms > self.config.timeout_s * 1000.0:
            raise TimeoutError(f"delai depasse ({elapsed_ms:.0f} ms > {self.config.timeout_s * 1000:.0f} ms)")
        answers = result.get("answers", result)
        payload = {"answers": answers, "source": "laya", "latencyMs": elapsed_ms}
        return payload

    def decide(
        self,
        ctx: FranchiseContext,
        outcome: str = "pending",
        journal_path=None,
        raw: dict[str, Any] | None = None,
    ) -> GmDecision:
        """Decision complete : modele -> validation -> repli -> journal.

        `raw` permet d'injecter une reponse modele deja calculee (batch serve) ;
        par defaut le modele est interroge via `ask_laya`.
        """
        started = time.perf_counter()
        decision: GmDecision | None = None
        failure: str | None = None

        guarded = False
        if raw is None and self._agent is not None:
            try:
                raw = self.ask_laya(ctx)
            except Exception as error:  # delai, memoire…
                failure = f"{type(error).__name__}: {error}"
        if raw is not None:
            try:
                decision = validate_decision(raw)
                # Garde-fou metier : le modele propose, la regle dispose.
                violations = business_violations(ctx, decision)
                if violations:
                    guarded = True
                    failure = "garde-fou metier : " + " ; ".join(violations)
                    decision = None
            except Exception as error:  # sortie invalide, format inattendu…
                failure = f"{type(error).__name__}: {error}"
                decision = None
        elif self.config.backend in ("auto", "laya"):
            # Backend laya demande mais modele non charge : c'est un repli.
            failure = self._load_error or "modele laya indisponible"
            decision = None

        if decision is None:
            decision = rules_decision(
                ctx,
                note=("repli sur les regles" + (f" — {failure}" if failure else ""))
                if failure
                else "regles metier",
            )
            if failure:
                decision.source = "guarded" if guarded else "fallback"
                decision.note = f"{'regle retenue' if guarded else 'repli sur les regles'} — {failure}"

        decision.latency_ms = decision.latency_ms or (time.perf_counter() - started) * 1000.0

        if self.config.journal:
            append_decision(
                ctx.to_dict(),
                decision.to_dict(),
                model_version=self.model_version,
                adapter_version=ADAPTER_VERSION,
                outcome=outcome,
                journal_path=journal_path,
            )
        return decision


def make_policy(backend: str = "auto", **kwargs: Any) -> GmPolicy:
    return GmPolicy(GmPolicyConfig(backend=backend, **kwargs))
