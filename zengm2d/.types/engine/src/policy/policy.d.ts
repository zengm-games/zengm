/**
 * Contrat de politique de decision (spec section 7.2).
 * Le moteur ne connait que cette interface : il peut donc fonctionner avec la
 * politique heuristique (repli) ou avec le modele entraine.
 */
import type { EngineAttributes } from "../attributes.ts";
import type { CoverageKind } from "../defensiveProfile.ts";
import type { Vec2 } from "../court.ts";
import type { Rng } from "../rng.ts";
import type { SportConfig } from "../sportConfig.ts";
import type { ShotType } from "../shooting.ts";
import type { TeamSide } from "../types.ts";
import type { PlayAction, PlayerRole } from "../tactics.ts";
export type PolicyPlayerView = {
    pid: number;
    team: TeamSide;
    x: number;
    y: number;
    vx: number;
    vy: number;
    attrs: EngineAttributes;
    fouls: number;
    /** Reserve d'effort [0..100] : la decision doit evaluer la meme adresse que le tir. */
    stamina: number;
    onCourt: boolean;
    assignedManPid: number | null;
};
/** Contexte de transition/contre-attaque, calcule par le moteur (sans RNG). */
export type TransitionContext = {
    /** Fenetre de transition encore active (flag de possession + fastBreakSeconds). */
    active: boolean;
    /** Avantage clair : le porteur peut attaquer le cercle sans reset. */
    fastBreak: boolean;
    /** Attaquants devant le ballon moins defenseurs encore devant. */
    numbersAdvantage: number;
    /** Defenseurs pris de vitesse (plus loin du panier que le porteur). */
    defendersBehindBall: number;
    handlerDistanceToHoop: number;
    nearestDefenderDist: number;
    /** Le porteur est le joueur le plus avance vers le panier de son equipe. */
    handlerAheadOfTeammates: boolean;
    /** Aucun defenseur dans le couloir direct porteur -> panier. */
    clearPathToRim: boolean;
};
/** Phase d'execution d'un ecran (sans ballon ou sur ballon), en secondes de jeu. */
export type ScreenPhase = "walk" | "set" | "hold" | "after";
/** Mismatch favorable a l'attaque apres un switch (taille relative). */
export type ScreenMismatch = "handler" | "roller";
/**
 * Etat de coordination collective expose par le moteur au decideur (moteur
 * 1.25.0). Sans lui, la politique ne voit que des positions : elle ne sait pas
 * qu'un ecran est pose, qu'un switch a cree un mismatch ou qu'un couloir est
 * encombre. Optionnel pour les fixtures synthetiques (le helper
 * `screenCoordination` le derive alors de la geometrie).
 */
export type CoordinationState = {
    screenPhase: ScreenPhase | null;
    screenSetterPid: number | null;
    screenMismatch: ScreenMismatch | null;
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
    /** Passes deja jouees dans la possession (pas dans le vecteur de features). */
    passCount: number;
    /** Ecran sur ballon planifie pour cette possession (PnR, decision moteur). */
    ballScreen: boolean;
    /**
     * Couverture decidee par la defense sur cet ecran (moteur 1.12.0) ; null hors
     * PnR. Lu par `movement.ts`, jamais par le vecteur de features du modele.
     */
    ballScreenCoverage: CoverageKind | null;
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
    /** Phase du ballon au moment de la vue (observation seule, pas une feature). */
    ballMode: "held" | "pass" | "shot" | "loose" | "dead" | "drop";
    /** Vecteur de features (schema v2 : 134 valeurs). */
    features: number[];
    /** Etat de coordination collective (PnR, switch, couloir). */
    coordination?: CoordinationState;
    /** Lecture de l'espace libre autour du porteur (couloir, isolement). */
    space?: import("./space.ts").OpenSpace;
    /** Contraintes tactiques actives (peut etre null : aucune contrainte). */
    tactic?: import("../tacticConstraints.ts").TacticConstraints | null;
    /** Tactiques d'equipe (moteur 1.18.0) : roles, circulation, placement. */
    roles?: Record<number, PlayerRole>;
    /** 0..100, 50 neutre : volume de circulation desire par l'attaque. */
    ballMovement?: number;
    /** 0..100, 50 neutre : profondeur d'aide de la defense. */
    defenseHelp?: number;
    /** 0..100, 50 neutre : pression de la defense sur le porteur. */
    defensePressure?: number;
    /** Poseur d'ecran designe par le systeme actif (sinon null). */
    designatedScreenerPid?: number | null;
    /** Systeme actif (lecture du mouvement). */
    setAction?: PlayAction | null;
    /** Bonus de qualite si le porteur est dans une zone d'attaque (J8). */
    inAttackZoneBonus: number;
    /** Contexte de contre-attaque (absent = possession placee). */
    transition?: TransitionContext;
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
/**
 * Destinataires de passe indexes par slot (schema v3).
 *
 * L'index d'un `PASS_TO_<k>` est defini ici une seule fois : coequiipers sur le
 * terrain, porteur exclu, tries par pid croissant. La construction du masque
 * (`simulation.ts`), la politique heuristique, la politique neuronale et
 * l'export dataset passent tous par cette fonction — sinon une meme action
 * designerait deux joueurs differents selon le code chemin.
 */
export declare const passTargets: (players: readonly PolicyPlayerView[], team: TeamSide, handlerPid: number | null) => number[];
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
