/**
 * Features du modele (spec section 12.2) — `zengm2d.feature-schema.v1`.
 * L'ordre est fige : toute evolution doit changer la version du schema.
 */
import type { EngineAttributes } from "./attributes.ts";
import type { Vec2 } from "./court.ts";
import type { SportConfig } from "./sportConfig.ts";
import type { TeamSide } from "./types.ts";
export declare const FEATURE_SCHEMA = "zengm2d.feature-schema.v2";
export declare const PLAYER_FEATURE_COUNT = 12;
export declare const CONTEXT_FEATURE_COUNT = 14;
export declare const FEATURE_COUNT: number;
export declare const ACTIONS: string[];
export declare const ACTION_COUNT: number;
export type FeaturePlayer = {
    pid: number;
    team: TeamSide;
    x: number;
    y: number;
    vx: number;
    vy: number;
    attrs: EngineAttributes;
};
export type FeatureContext = {
    /** Exactement 10 joueurs, ordre : equipe 0 (5) puis equipe 1 (5). */
    players: FeaturePlayer[];
    ball: {
        x: number;
        y: number;
        z: number;
        holderId: number | null;
    };
    hoop: Vec2;
    opponentHoop: Vec2;
    shotClock: number;
    period: number;
    clockRemaining: number;
    scoreDiff: number;
    possession: TeamSide;
    defendersInPaint: number;
    openShotQuality: number;
    /** Secondes ecoulees dans la possession (schema v2). */
    possessionElapsed?: number;
    /** Instant de tir vise par le plan de possession (schema v2). */
    plannedShotAt?: number;
    cfg: SportConfig;
};
/**
 * Normalisation : toutes les valeurs sont ramenees dans [-1, 1] ou [0, 1] pour
 * que l'entrainement soit stable sans couche de normalisation supplementaire.
 */
export declare const buildFeatureVector: (ctx: FeatureContext) => number[];
