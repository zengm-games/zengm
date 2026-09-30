/**
 * Features du modele (spec section 12.2) — voir `FEATURE_SCHEMA`.
 * L'ordre est fige : toute evolution doit changer la version du schema.
 *
 * v2 : 134 features (10 joueurs x 12 + contexte 14), 10 actions dont un PASS
 *      global (le destinataire etait choisi par une regle hors modele).
 * v3 : 144 features (10 joueurs x 13 + contexte 14), 13 actions.
 *      - feature joueur n 13 : stamina COURANTE [0..1]. Le schema v2 ne portait
 *        que `endurance` statique : le modele ne pouvait pas voir la fatigue
 *        dans laquelle la decision est prise, alors que l'heuristique evalue
 *        chaque tir avec `stamina` (`heuristic.ts`).
 *      - PASS eclate en PASS_TO_0..3 (slots = coequipiers sur le terrain,
 *        index par pid croissant, porteur exclu, cf. `passTargets`). Avec le
 *        PASS global, le reseau ne choisissait JAMAIS le destinataire : son
 *        plafond sur la passe etait structurellement sous l'heuristique.
 */
import type { EngineAttributes } from "./attributes.ts";
import type { Vec2 } from "./court.ts";
import type { SportConfig } from "./sportConfig.ts";
import type { TeamSide } from "./types.ts";
export declare const FEATURE_SCHEMA = "zengm2d.feature-schema.v3";
export declare const PLAYER_FEATURE_COUNT = 13;
export declare const CONTEXT_FEATURE_COUNT = 14;
export declare const FEATURE_COUNT: number;
export declare const ACTIONS: string[];
export declare const ACTION_COUNT: number;
/** Nombre de slots de passe (4 coequipiers en 5v5, format du vecteur de features). */
export declare const PASS_SLOT_COUNT = 4;
/** Actions de tir (tir de champ, par zone). */
export declare const SHOOT_ACTIONS: readonly ["SHOOT_AT_RIM", "SHOOT_LOW_POST", "SHOOT_MID_RANGE", "SHOOT_THREE"];
export declare const isShootAction: (action: string) => boolean;
export declare const isPassAction: (action: string) => boolean;
/** Slot d'une action PASS_TO_<k> ; -1 si ce n'est pas une action de passe. */
export declare const passSlotOf: (action: string) => number;
export type FeaturePlayer = {
    pid: number;
    team: TeamSide;
    x: number;
    y: number;
    vx: number;
    vy: number;
    attrs: EngineAttributes;
    /** Reserve d'effort courante [0..100] (schema v3). */
    stamina: number;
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
