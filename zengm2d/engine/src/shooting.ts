/**
 * Modele de tir (spec sections 6 et 9) : probabilites de reussite par zone,
 * modulees par l'adresse du tireur, la distance et la contestation.
 * Ces constantes sont le coeur du calibrage statistique : elles sont regroupees
 * ici pour etre ajustables et documentees.
 */
import type { EngineAttributes } from "./attributes.ts";
import type { SportConfig } from "./sportConfig.ts";

export type ShotType = "atRim" | "lowPost" | "midRange" | "threePointer" | "putBack" | "tipIn";

export const SHOT_VALUE = (shotType: ShotType): 2 | 3 =>
	shotType === "threePointer" ? 3 : 2;

export const SHOT_BASE = {
	atRim: 0.67,
	lowPost: 0.5,
	midRange: 0.445,
	threePointer: 0.4,
	putBack: 0.56,
	tipIn: 0.58,
};

/** Poids de la contestation par zone (plus faible sur les tirs exterieurs). */
export const CONTEST_WEIGHT = {
	atRim: 0.1,
	lowPost: 0.08,
	midRange: 0.07,
	threePointer: 0.05,
	putBack: 0.1,
	tipIn: 0.1,
};

export const shooterRatingFor = (shotType: ShotType, a: EngineAttributes): number => {
	if (shotType === "threePointer") {
		return a.threeShooting;
	}
	if (shotType === "atRim" || shotType === "putBack" || shotType === "tipIn") {
		return a.insideShooting;
	}
	return a.midShooting;
};

/**
 * Probabilite de reussite.
 * - adresse du tireur : +/- 9 points de pourcentage sur toute l'echelle (0..100)
 * - distance : penalite au-dela de la distance nominale de la zone
 * - contestation : 0 = libre, 1 = tres conteste (-12 points de pourcentage)
 */
export const shotMakeProbability = (
	shotType: ShotType,
	attrs: EngineAttributes,
	distToHoop: number,
	contest: number,
	cfg: SportConfig,
): number => {
	const base = SHOT_BASE[shotType];
	const rating = shooterRatingFor(shotType, attrs);
	let p = base + ((rating - 50) / 50) * 0.09;

	if (shotType === "threePointer") {
		p -= Math.max(0, distToHoop - cfg.threePointRadius) * 0.045;
		p -= Math.max(0, cfg.threePointRadius - distToHoop) * 0.02;
	} else if (shotType === "midRange") {
		p -= Math.max(0, distToHoop - 4.6) * 0.035;
	} else {
		p -= Math.max(0, distToHoop - 1.4) * 0.05;
	}

	p -= Math.min(1, contest) * CONTEST_WEIGHT[shotType];

	if (p < 0.02) {
		return 0.02;
	}
	if (p > 0.95) {
		return 0.95;
	}
	return p;
};

/** Probabilite de lancer franc reussi. Cible de ligue : ~0.78. */
export const freeThrowProbability = (attrs: EngineAttributes): number => {
	const p = 0.68 + 0.0013 * attrs.freeThrow;
	return Math.min(0.95, Math.max(0.4, p));
};

/** Probabilite qu'un tir soit contré, selon la contestation et le contreur. */
export const blockProbability = (
	shotType: ShotType,
	blocker: EngineAttributes | null,
	contest: number,
): number => {
	if (!blocker || contest < 0.35) {
		return 0;
	}
	const base = shotType === "threePointer" ? 0.024 : 0.088;
	const skill = (blocker.blocking - 50) / 50;
	return Math.max(0, Math.min(0.22, base * (1 + skill) * contest));
};

/** Probabilite qu'un tir provoque une faute (2 ou 3 lancers). */
export const shootingFoulProbability = (
	shotType: ShotType,
	defender: EngineAttributes | null,
	contest: number,
): number => {
	const base = shotType === "threePointer" ? 0.058 : 0.135;
	const fouling = defender ? (defender.fouling - 50) / 50 : 0;
	return Math.max(0.01, Math.min(0.3, base * (1 + 0.35 * fouling) * (0.7 + 0.6 * contest)));
};
