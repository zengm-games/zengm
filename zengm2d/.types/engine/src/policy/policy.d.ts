/**
 * Contrat de politique de decision (spec section 7.2).
 * Le moteur ne connait que cette interface : il peut donc fonctionner avec la
 * politique heuristique (repli) ou avec le modele entraine.
 */
import type { EngineAttributes } from "../attributes.ts";
import type { Vec2 } from "../court.ts";
import type { Rng } from "../rng.ts";
import type { SportConfig } from "../sportConfig.ts";
import type { ShotType } from "../shooting.ts";
import type { TeamSide } from "../types.ts";
export type PolicyPlayerView = {
    pid: number;
    team: TeamSide;
    x: number;
    y: number;
    vx: number;
    vy: number;
    attrs: EngineAttributes;
    fouls: number;
    onCourt: boolean;
    assignedManPid: number | null;
};
export type PolicyView = {
    tick: number;
    players: PolicyPlayerView[];
    ball: {
        x: number;
        y: number;
        z: number;
        holderId: number | null;
    };
    hoop: Vec2;
    ownHoop: Vec2;
    possession: TeamSide;
    handlerPid: number | null;
    shotClock: number;
    period: number;
    clockRemaining: number;
    scoreDiff: number;
    /** Temps de jeu ecoule depuis le debut de la possession. */
    possessionElapsed: number;
    /** Instant de tir vise par le plan de possession (secondes de jeu). */
    plannedShotAt: number;
    /** Affectation des emplacements de spacing (pid -> position cible). */
    spotAssignments: Record<number, Vec2>;
    /** Zone de tir visee par la possession (pilote le deplacement du porteur). */
    plannedZone: ShotType;
    /** Qualite du tir disponible (0..1). */
    shotQuality: number;
    /** Contestation du porteur (0..1). */
    contest: number;
    /** Masque d'actions valides (1 = possible) indexe comme features.ACTIONS. */
    actionMask: number[];
    /** Vecteur de features (schema v2 : 134 valeurs). */
    features: number[];
    /** Contraintes tactiques actives (peut etre null : aucune contrainte). */
    tactic?: import("../tacticConstraints.ts").TacticConstraints | null;
    /** Bonus de qualite si le porteur est dans une zone d'attaque (J8). */
    inAttackZoneBonus: number;
    cfg: SportConfig;
    /** Flux aleatoire dedie a la politique (deterministe). */
    rng: Rng;
};
export type ActionDecision = {
    pid: number;
    action: string;
    shotType?: ShotType;
    targetPid?: number;
    targetX?: number;
    targetY?: number;
};
export type MoveIntent = {
    pid: number;
    x: number;
    y: number;
    state: string;
};
export interface MatchPolicy {
    id: string;
    version: string;
    kind: "heuristic" | "neural";
    decide(view: PolicyView): ActionDecision[];
    move(view: PolicyView): MoveIntent[];
    /**
     * Signale une inference en echec (l'appelant fournit la vue quand elle est
     * disponible ; le moteur peut aussi signaler une erreur hors decision).
     */
    onInferenceError?(error: Error, view?: PolicyView): void;
}
