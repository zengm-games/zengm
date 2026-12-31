/**
 * Modele de tir (spec sections 6 et 9) : probabilites de reussite par zone,
 * modulees par l'adresse du tireur, la distance et la contestation.
 * Ces constantes sont le coeur du calibrage statistique : elles sont regroupees
 * ici pour etre ajustables et documentees.
 */
import { type EngineAttributes } from "./attributes.ts";
import type { SportConfig } from "./sportConfig.ts";
export type ShotType = "atRim" | "lowPost" | "midRange" | "threePointer" | "putBack" | "tipIn";
export declare const SHOT_VALUE: (shotType: ShotType) => 2 | 3;
export declare const SHOT_BASE: {
    atRim: number;
    lowPost: number;
    midRange: number;
    threePointer: number;
    putBack: number;
    tipIn: number;
};
/** Poids de la contestation par zone (plus faible sur les tirs exterieurs). */
export declare const CONTEST_WEIGHT: {
    atRim: number;
    lowPost: number;
    midRange: number;
    threePointer: number;
    putBack: number;
    tipIn: number;
};
export declare const shooterRatingFor: (shotType: ShotType, a: EngineAttributes) => number;
/**
 * Perte d'adresse maximale a plat (points de pourcentage de probabilite de
 * reussite), a la meme forme convexe que l'acceleration. Indispensable et non
 * decoratif : sans ce terme, la fatigue ne faisait que ralentir l'attaque, qui
 * se refugiasit alors sur le tir exterieur — mesure du 26/09, une equipe a `endu`
 * 20 tirait plus de trois points et les mettait mieux (tpa 35,6 / 37,0 % contre
 * 34,0 / 32,4 % a `endu` 90) et marquait donc PLUS de points. Ralentir sans
 * devenir moins efficace, dans ce moteur, c'etait un gain.
 */
export declare const FATIGUE_SHOOT_PENALTY = 0.08;
/**
 * Probabilite de reussite.
 * - adresse du tireur : +/- 9 points de pourcentage sur toute l'echelle (0..100)
 * - distance : penalite au-dela de la distance nominale de la zone
 * - contestation : 0 = libre, 1 = tres conteste (-12 points de pourcentage)
 * - fatigue : jusqu'a -8 points de pourcentage a plat (loi convexe)
 */
export declare const shotMakeProbability: (shotType: ShotType, attrs: EngineAttributes, distToHoop: number, contest: number, staminaNow: number, cfg: SportConfig) => number;
/** Probabilite de lancer franc reussi. Cible de ligue : ~0.78. */
export declare const freeThrowProbability: (attrs: EngineAttributes, staminaNow: number) => number;
/** Probabilite qu'un tir soit contré, selon la contestation et le contreur. */
export declare const blockProbability: (shotType: ShotType, blocker: EngineAttributes | null, contest: number) => number;
/** Probabilite qu'un tir provoque une faute (2 ou 3 lancers). */
export declare const shootingFoulProbability: (shotType: ShotType, defender: EngineAttributes | null, contest: number) => number;
