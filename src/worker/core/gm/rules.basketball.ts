/**
 * Port TypeScript de `zengm2d/gm/rules.py` : baseline deterministe et repli
 * zero-Python du pont laya. Les seuils DOIVENT rester identiques au Python ;
 * la parite est verifiee par un fixture (voir rules.basketball.test.ts) calcule
 * sur les 5 scenarios de `zengm2d/gm/evaluate.py`.
 */
import {
	type LayaGmContext,
	type LayaGmDecisionCore,
	LAYA_CAP_MOVES,
	LAYA_ROTATIONS,
	LAYA_STRATEGIES,
	LAYA_TRADE_FOCI,
	type LayaCapMove,
	type LayaRotation,
	type LayaStrategy,
	type LayaTradeFocus,
} from "../../../common/layaGm.ts";

export class InvalidLayaDecisionError extends Error {}

/**
 * Valide une decision brute (serveur GM ou modele) : champ manquant ou valeur
 * hors des choix fermes -> InvalidLayaDecisionError, jamais une decision improbable.
 */
export const validateLayaDecisionCore = (raw: any): LayaGmDecisionCore => {
	if (raw === null || typeof raw !== "object") {
		throw new InvalidLayaDecisionError("decision must be an object");
	}
	const check = (key: string, allowed: readonly string[]): string => {
		const value = raw[key];
		if (typeof value !== "string" || !allowed.includes(value)) {
			throw new InvalidLayaDecisionError(
				`invalid ${key}=${String(value)} (expected one of ${allowed.join(", ")})`,
			);
		}
		return value;
	};
	return {
		strategy: check("strategy", LAYA_STRATEGIES) as LayaStrategy,
		tradeFocus: check("tradeFocus", LAYA_TRADE_FOCI) as LayaTradeFocus,
		capMove: check("capMove", LAYA_CAP_MOVES) as LayaCapMove,
		rotation: check("rotation", LAYA_ROTATIONS) as LayaRotation,
	};
};

/** Miroir exact de `rules_decision` (zengm2d/gm/rules.py). */
export const rulesDecision = (ctx: LayaGmContext): LayaGmDecisionCore => {
	const winPct = ctx.winPct;
	// Un noyau vieillissant ne justifie une reconstruction que si les resultats
	// ne suivent pas : une equipe qui gagne se retouche (retool).
	const rebuilding =
		winPct < 0.4 || (ctx.roster.coreAge >= 30 && winPct < 0.55);
	const contending = winPct >= 0.58 && ctx.roster.starOvr >= 62;
	const depleted = ctx.roster.injuredCount >= 3 || ctx.roster.size < 8;
	const overTax =
		ctx.finances.luxuryTaxLine > 0 &&
		ctx.finances.payroll > ctx.finances.luxuryTaxLine;
	const late = ctx.gamesLeft <= 20;

	// Strategie : le bilan et l'age du noyau commandent.
	let strategy: LayaStrategy;
	if (contending && !rebuilding) {
		strategy = "contend";
	} else if (rebuilding) {
		strategy = "rebuild";
	} else {
		strategy = "retool";
	}

	// Marche : une equipe qui gagne cherche un renfort, sinon des choix.
	let tradeFocus: LayaTradeFocus;
	if (strategy === "contend") {
		tradeFocus = ctx.finances.capSpace >= 0 ? "star" : "depth";
	} else if (strategy === "rebuild") {
		tradeFocus = "picks";
	} else {
		tradeFocus = depleted ? "depth" : "picks";
	}

	// Finances : au-dessus de la taxe, on degage de la masse salariale.
	let capMove: LayaCapMove;
	if (overTax && !contending) {
		capMove = "clear_space";
	} else if (
		(strategy === "contend" || strategy === "retool") &&
		ctx.finances.capSpace > 0 &&
		ctx.roster.starOvr >= 58
	) {
		capMove = "extend_core";
	} else {
		capMove = "stand_pat";
	}

	// Rotation : une equipe hors course developpe ses jeunes en fin de saison.
	const rotation: LayaRotation =
		(strategy === "rebuild" && late) || depleted ? "develop_youth" : "win_now";

	return {
		strategy,
		tradeFocus,
		capMove,
		rotation,
	};
};

/** Miroir exact de `business_violations` (zengm2d/gm/rules.py). */
export const businessViolations = (
	ctx: LayaGmContext,
	decision: LayaGmDecisionCore,
): string[] => {
	const problems: string[] = [];
	const winPct = ctx.winPct;

	if (winPct >= 0.65 && decision.strategy === "rebuild") {
		problems.push(`rebuild with a ${(winPct * 100).toFixed(0)}% win rate`);
	}
	if (winPct <= 0.35 && decision.tradeFocus === "star") {
		problems.push(
			`chasing a star with a ${(winPct * 100).toFixed(0)}% win rate`,
		);
	}
	if (
		ctx.finances.overTax &&
		winPct < 0.55 &&
		decision.capMove === "extend_core"
	) {
		problems.push(
			"extending the core over the tax line without playoff ambition",
		);
	}
	if (ctx.roster.injuredCount >= 3 && decision.rotation !== "develop_youth") {
		problems.push(
			`depleted roster (${ctx.roster.injuredCount} injured) but rotation ${decision.rotation}`,
		);
	}
	return problems;
};
