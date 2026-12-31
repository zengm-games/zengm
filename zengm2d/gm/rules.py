"""
Backend GM deterministe (regles metier) — baseline et repli obligatoire.

Il sert deux fois (spec GM) :
  - **repli** quand laya-mlx est indisponible, lent ou renvoie une sortie invalide ;
  - **reference** pour comparer les decisions du modele lors de l'evaluation.
"""
from __future__ import annotations

from contract import FranchiseContext, GmDecision


def rules_decision(ctx: FranchiseContext, note: str = "regles metier") -> GmDecision:
    win_pct = ctx.win_pct
    # Un noyau vieillissant ne justifie une reconstruction que si les resultats
    # ne suivent pas : une equipe qui gagne se retouche (retool), elle ne casse
    # pas son effectif (criteres metier verifies par evaluate.py).
    rebuilding = win_pct < 0.40 or (ctx.core_age >= 30.0 and win_pct < 0.55)
    contending = win_pct >= 0.58 and ctx.star_ovr >= 62.0
    depleted = ctx.injured_count >= 3 or ctx.roster_size < 8
    over_tax = ctx.luxury_tax_line > 0 and ctx.payroll > ctx.luxury_tax_line
    late = ctx.games_left <= 20

    # Strategie : le bilan et l'age du noyau commandent.
    if contending and not rebuilding:
        strategy = "contend"
    elif rebuilding:
        strategy = "rebuild"
    else:
        strategy = "retool"

    # Marche : une equipe qui gagne cherche un renfort, sinon des choix.
    if strategy == "contend":
        trade_focus = "star" if ctx.cap_space >= 0 else "depth"
    elif strategy == "rebuild":
        trade_focus = "picks"
    else:
        trade_focus = "depth" if depleted else "picks"

    # Finances : au-dessus de la taxe, on degage de la masse salariale.
    if over_tax and not contending:
        cap_move = "clear_space"
    elif strategy in ("contend", "retool") and ctx.cap_space > 0 and ctx.star_ovr >= 58.0:
        cap_move = "extend_core"
    else:
        cap_move = "stand_pat"

    # Rotation : une equipe hors course developpe ses jeunes en fin de saison.
    rotation = "develop_youth" if (strategy == "rebuild" and late) or depleted else "win_now"

    return GmDecision(
        strategy=strategy,
        trade_focus=trade_focus,
        cap_move=cap_move,
        rotation=rotation,
        source="rules",
        note=note,
    )


def business_violations(ctx: FranchiseContext, decision) -> list[str]:
    """Invariants metier : un GM ne doit pas prendre de decision destructrice.

    C'est le garde-fou applique au modele : le modele propose, la regle dispose.
    """
    problems: list[str] = []
    data = ctx.to_dict()
    roster = data["roster"]
    finances = data["finances"]
    win_pct = data["winPct"]

    if win_pct >= 0.65 and decision.strategy == "rebuild":
        problems.append(f"reconstruction alors que le bilan est de {win_pct:.0%}")
    if win_pct <= 0.35 and decision.trade_focus == "star":
        problems.append(f"ciblage d'une superstar avec {win_pct:.0%} de victoires")
    if finances["overTax"] and win_pct < 0.55 and decision.cap_move == "extend_core":
        problems.append("prolongation du noyau au-dessus de la taxe sans ambition sportive")
    if roster["injuredCount"] >= 3 and decision.rotation != "develop_youth":
        problems.append(f"effectif decime ({roster['injuredCount']} blesses) mais rotation {decision.rotation}")
    return problems
