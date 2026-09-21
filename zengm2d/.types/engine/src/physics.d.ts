import type { SportConfig } from "./sportConfig.ts";
import type { SimPlayer } from "./types.ts";
export declare const GRAVITY = 9.81;
export declare const FLOOR_RESTITUTION = 0.75;
export declare const FLOOR_TANGENTIAL_LOSS = 0.18;
export declare const MIN_BODY_DISTANCE = 0.6;
/**
 * Integre un joueur vers sa cible : acceleration bornee par les attributs,
 * frottement, vitesse max, bornage au terrain. Deterministe (pas d'aleatoire).
 */
export declare const steerPlayer: (p: SimPlayer, dt: number, cfg: SportConfig) => void;
/**
 * Separation des corps : ordre fixe par (team, pid) pour rester deterministe.
 */
export declare const separateBodies: (players: SimPlayer[]) => void;
export type Projectile = {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
};
/**
 * Vitesse initiale pour atteindre `to` en `flightTime` secondes, en respectant
 * une gravite constante (resolution balistique exacte).
 */
export declare const solveBallisticVelocity: (from: {
    x: number;
    y: number;
    z: number;
}, to: {
    x: number;
    y: number;
    z: number;
}, flightTime: number, gravity?: number) => {
    vx: number;
    vy: number;
    vz: number;
};
export declare const stepProjectile: (b: Projectile, dt: number) => {
    bounced: boolean;
    landed: boolean;
};
/** Temps de vol plausible d'un tir en fonction de la distance. */
export declare const shotFlightTime: (distance: number) => number;
/** Temps de vol d'une passe. */
export declare const passFlightTime: (distance: number) => number;
