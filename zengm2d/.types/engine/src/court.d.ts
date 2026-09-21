/**
 * Geometrie du terrain (spec section 3). Unites : metres.
 * Repere : x dans [0, courtLength] (longueur), y dans [0, courtWidth].
 * L'origine est au coin : panier 0 cote x petit, panier 1 cote x grand.
 */
import type { SportConfig } from "./sportConfig.ts";
export declare const HOOP_X_INSET = 1.575;
export declare const RIM_HEIGHT = 3.05;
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
/** Emplacements de spacing en attaque pour une equipe (relatifs au panier). */
export declare const OFFENSE_SPOTS: (hoop: Vec2, cfg: SportConfig) => Vec2[];
