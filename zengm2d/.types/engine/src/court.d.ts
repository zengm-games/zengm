/**
 * Geometrie du terrain (spec section 3). Unites : metres.
 * Repere : x dans [0, courtLength] (longueur), y dans [0, courtWidth].
 * L'origine est au coin : panier 0 cote x petit, panier 1 cote x grand.
 */
import type { SportConfig } from "./sportConfig.ts";
export declare const HOOP_X_INSET = 1.575;
export declare const RIM_HEIGHT = 3.05;
export declare const RIM_RADIUS = 0.2286;
export declare const BACKBOARD_OFFSET = 0.375;
export declare const BACKBOARD_HALF_WIDTH = 0.9;
export declare const BALL_RADIUS = 0.12;
export declare const PAINT_WIDTH = 4.9;
export declare const PAINT_DEPTH = 5.8;
export declare const FREE_THROW_DEPTH = 4.6;
export declare const CENTER_CIRCLE_RADIUS = 1.8;
export declare const MIN_PLAYER_MARGIN = 0.5;
export type Vec2 = {
    x: number;
    y: number;
};
export declare const hopPositions: (cfg: SportConfig) => Vec2[];
/** Panier attaque par une equipe (change a la mi-temps). */
export declare const attackHoopIndex: (team: 0 | 1, period: number) => 0 | 1;
export declare const attackHoop: (team: 0 | 1, period: number, cfg: SportConfig) => Vec2;
export declare const defensiveHoop: (team: 0 | 1, period: number, cfg: SportConfig) => Vec2;
export declare const distance: (a: Vec2, b: Vec2) => number;
export declare const distanceToHoop: (p: Vec2, hoop: Vec2) => number;
/** Rayon de l'arc a 3 points a la hauteur y (l'arc est circulaire). */
export declare const isThreePoint: (p: Vec2, hoop: Vec2, cfg: SportConfig) => boolean;
/** Position de lancer franc (index 0..2, 0 = premier). */
export declare const freeThrowSpot: (hoop: Vec2, index: number) => Vec2;
export declare const clampPosition: (x: number, y: number, cfg: SportConfig) => Vec2;
export declare const isOutOfBounds: (x: number, y: number, cfg: SportConfig) => boolean;
/** Zone de rebond attendue selon le type de tir (spec section 6.5). */
export declare const reboundSpot: (shotType: string, hoop: Vec2, shortSide: boolean, cfg: SportConfig) => Vec2;
/** Aire de l'enveloppe convexe de `points` (m^2) ; 0 si moins de 3 points. */
export declare const hullArea: (points: Vec2[]) => number;
/**
 * Sous-ensemble de `k` spots qui s'epargne le mieux mutuellement (distance
 * minimale entre deux hommes maximisee, porteur inclus dans la comparaison).
 * Deterministe et sans RNG : c'est la definition du spacing — cinq hommes qui
 * occupent cinq couloirs — et l'appariement « le plus loin du porteur » ne la
 * donnait pas (deux hommes du meme cote, corner oppose laisse vacant). A score
 * egal, le premier sous-ensemble dans l'ordre d'indice gagne.
 */
export declare const widestSpotSubset: (spots: Vec2[], handler: Vec2, k: number) => Vec2[];
/**
 * Emplacements de spacing en attaque pour une equipe (relatifs au panier).
 *
 * Carte de demi-terrain reelle : les deux coins contre la ligne de fond, les
 * slots sur l'arc cote ailes, le poste sur son block, la tete au-dela de l'arc.
 * L'ancienne carte placait les « coins » a 7,6 m de profondeur et 6 m lateral :
 * des ailes profondes, pas des corners.
 *
 * Avoir la carte ne suffit pas — l'aire d'enveloppe realisee depend de qui occupe
 * quel spot, d'ou `widestSpotSubset` ci-dessus.
 *
 * Ces spots sont des positions de spacing, jamais des positions de tir : notre arc
 * est modele par un cercle de rayon `threePointRadius`, donc un vrai coin NBA (6,7
 * m) y est interieur. Le point de tir du porteur reste decide par `zoneTarget`, qui
 * respecte l'arc — deplacer les spots ne change pas la distribution des tirs.
 */
export declare const OFFENSE_SPOTS: (hoop: Vec2, cfg: SportConfig) => Vec2[];
