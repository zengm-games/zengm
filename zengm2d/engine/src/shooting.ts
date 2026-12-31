/**
 * Modele de tir (spec sections 6 et 9) : probabilites de reussite par zone,
 * modulees par l'adresse du tireur, la distance et la contestation.
 * Ces constantes sont le coeur du calibrage statistique : elles sont regroupees
 * ici pour etre ajustables et documentees.
 */
import { fatigueDepletion, type EngineAttributes } from "./attributes.ts";
import type { SportConfig } from "./sportConfig.ts";

export type ShotType =
	| "atRim"
	| "lowPost"
	| "midRange"
	| "threePointer"
	| "putBack"
	| "tipIn";

export const SHOT_VALUE = (shotType: ShotType): 2 | 3 =>
	shotType === "threePointer" ? 3 : 2;

export const SHOT_BASE = {
	atRim: 0.72,
	lowPost: 0.54,
	midRange: 0.49,
	threePointer: 0.393,
	putBack: 0.61,
	tipIn: 0.63,
};

/** Poids de la contestation par zone (plus faible sur les tirs exterieurs). */
export const CONTEST_WEIGHT = {
	// Recales apres le fix defensif 1.10.0 : le defenseur goal-side conteste
	// reellement (conteste moyenne en hausse), le poids par unite de conteste
	// baisse d'autant pour tenir les references de tir.
	atRim: 0.07,
	lowPost: 0.056,
	midRange: 0.049,
	threePointer: 0.035,
	putBack: 0.1,
	tipIn: 0.1,
};

export const shooterRatingFor = (
	shotType: ShotType,
	a: EngineAttributes,
): number => {
	if (shotType === "threePointer") {
		return a.threeShooting;
	}
	if (
		shotType === "atRim" ||
		shotType === "lowPost" ||
		shotType === "putBack" ||
		shotType === "tipIn"
	) {
		return a.insideShooting;
	}
	return a.midShooting;
};

/**
 * Perte d'adresse maximale a plat (points de pourcentage de probabilite de
 * reussite), a la meme forme convexe que l'acceleration. Indispensable et non
 * decoratif : sans ce terme, la fatigue ne faisait que ralentir l'attaque, qui
 * se refugiasit alors sur le tir exterieur — mesure du 26/09, une equipe a `endu`
 * 20 tirait plus de trois points et les mettait mieux (tpa 35,6 / 37,0 % contre
 * 34,0 / 32,4 % a `endu` 90) et marquait donc PLUS de points. Ralentir sans
 * devenir moins efficace, dans ce moteur, c'etait un gain.
 */
export const FATIGUE_SHOOT_PENALTY = 0.08;

/**
 * Probabilite de reussite.
 * - adresse du tireur : +/- 9 points de pourcentage sur toute l'echelle (0..100)
 * - distance : penalite au-dela de la distance nominale de la zone
 * - contestation : 0 = libre, 1 = tres conteste (-12 points de pourcentage)
 * - fatigue : jusqu'a -8 points de pourcentage a plat (loi convexe)
 */
export const shotMakeProbability = (
	shotType: ShotType,
	attrs: EngineAttributes,
	distToHoop: number,
	contest: number,
	staminaNow: number,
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
	p -= FATIGUE_SHOOT_PENALTY * fatigueDepletion(staminaNow);

	if (p < 0.02) {
		return 0.02;
	}
	if (p > 0.95) {
		return 0.95;
	}
	return p;
};

/** Probabilite de lancer franc reussi. Cible de ligue : ~0.78. */
export const freeThrowProbability = (
	attrs: EngineAttributes,
	staminaNow: number,
): number => {
	const p =
		0.68 +
		0.0013 * attrs.freeThrow -
		FATIGUE_SHOOT_PENALTY * fatigueDepletion(staminaNow);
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
	// Le base interieur est cale sur ~5 contres par match : il suit la frequence
	// des tirs pris dans la raquette, donc se re-mesure quand le mouvement des
	// attaquants change (voir tools/calibrate.mjs).
	// Recale apres le fix defensif 1.10.0 (contrees plus contestees) : ~5/match.
	// 1.26.0 : la contestation pese moins lineairement (plancher 0,25 + 0,75 x
	// contest) et la base non-trois descend a 0,085 : l'heuristique, qui prend
	// des tirs moins contestes (48 % vs 61 %), etait sous la barre `blk` (4,4)
	// tandis que la neurale etait au plafond (5,5). Base 0,105 + facteur concave
	// (0,25 + 0,75 x contest) ramene les deux politiques autour de 5 contre 5.
	const base = shotType === "threePointer" ? 0.02 : 0.105;
	const skill = (blocker.blocking - 50) / 50;
	return Math.max(
		0,
		Math.min(0.22, base * (1 + skill) * (0.25 + 0.75 * contest)),
	);
};

/** Probabilite qu'un tir provoque une faute (2 ou 3 lancers). */
export const shootingFoulProbability = (
	shotType: ShotType,
	defender: EngineAttributes | null,
	contest: number,
): number => {
	// 1.25.0 : 0,062/0,150 -> 0,064/0,152 ; 1.26.0 : 0,058/0,141 (recalibration
	// fta/pf des deux politiques avec les drives).
	const base = shotType === "threePointer" ? 0.058 : 0.141;
	const fouling = defender ? (defender.fouling - 50) / 50 : 0;
	return Math.max(
		0.01,
		Math.min(0.3, base * (1 + 0.35 * fouling) * (0.7 + 0.6 * contest)),
	);
};
