/**
 * Modele de tir (spec sections 6 et 9) : probabilites de reussite par zone,
 * modulees par l'adresse du tireur, la distance et la contestation.
 * Ces constantes sont le coeur du calibrage statistique : elles sont regroupees
 * ici pour etre ajustables et documentees.
 */
import type { EngineAttributes } from "./attributes.ts";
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
 * Probabilite de reussite.
 * - adresse du tireur : +/- 9 points de pourcentage sur toute l'echelle (0..100)
 * - distance : penalite au-dela de la distance nominale de la zone
 * - contestation : 0 = libre, 1 = tres conteste (-12 points de pourcentage)
 */
export declare const shotMakeProbability: (shotType: ShotType, attrs: EngineAttributes, distToHoop: number, contest: number, cfg: SportConfig) => number;
/** Probabilite de lancer franc reussi. Cible de ligue : ~0.78. */
export declare const freeThrowProbability: (attrs: EngineAttributes) => number;
/** Probabilite qu'un tir soit contré, selon la contestation et le contreur. */
export declare const blockProbability: (shotType: ShotType, blocker: EngineAttributes | null, contest: number) => number;
/** Probabilite qu'un tir provoque une faute (2 ou 3 lancers). */
export declare const shootingFoulProbability: (shotType: ShotType, defender: EngineAttributes | null, contest: number) => number;
