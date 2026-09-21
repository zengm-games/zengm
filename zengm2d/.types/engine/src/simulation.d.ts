import { EventLog } from "./events.ts";
import type { MatchPolicy, MoveIntent } from "./policy/policy.ts";
import { Rng } from "./rng.ts";
import { type ShotType } from "./shooting.ts";
import { type SportConfig } from "./sportConfig.ts";
import { type TacticConstraints } from "./tacticConstraints.ts";
import { type TrajectoryMode } from "./trajectory.ts";
import type { InjuryReport, MatchOptions, MatchResult, SimPlayer, TeamSide, TeamStats, TrajectoryFrame } from "./types.ts";
export declare const ENGINE_VERSION = "1.0.0";
/**
 * Constantes de calibrage statistique (regroupees volontairement ici).
 * Elles ont ete ajustees pour que les distributions produites tombent dans la
 * tolerance de `references/league-references.json` (voir tools/calibrate.mjs).
 */
export declare const TUNING: {
    possessionShotAt: {
        mean: number;
        sigma: number;
        min: number;
        max: number;
    };
    /** Pente de la preference temporelle : plus elle est forte, plus la
     *  possession est longue (le tir doit etre vraiment bon pour partir tot). */
    shotTimePreferenceSlope: number;
    secondChanceShotAt: {
        mean: number;
        sigma: number;
        min: number;
        max: number;
    };
    zonePriors: {
        threePointer: number;
        atRim: number;
        lowPost: number;
        midRange: number;
    };
    turnoverPerDecision: number;
    turnoverMix: {
        badPass: number;
        lostBall: number;
        travel: number;
        offFoul: number;
    };
    nonShootingFoulPerDecision: number;
    reboundDelayTicks: number;
    offensiveReboundBase: number;
    /**
     * Part des rebonds non credites a un joueur (rebond d'equipe, balle morte) :
     * cale les rebonds individuels sur les references de ligue.
     */
    deadBallReboundRate: number;
    /** Probabilite qu'une perte de balle soit credited a un intercepteur. */
    stealCreditRate: number;
    assistRate: number;
    madeBasketStoppageSeconds: number;
    decisionIntervalTicks: number;
    moveRefreshTicks: number;
    injuryPerPlayerMinute: number;
    substitutionWindowSeconds: number;
    contestDistance: number;
    fastBreakSeconds: number;
};
type BallMode = "held" | "pass" | "shot" | "loose" | "dead";
type FlightInfo = {
    shooterId: number;
    shotType: ShotType;
    value: 2 | 3;
    made: boolean;
    contest: number;
    releaseTick: number;
    arriveTick: number;
    assistedCandidate: number | null;
    secondChance: boolean;
    fastBreak: boolean;
};
type FreeThrowState = {
    shooterId: number;
    team: TeamSide;
    attempts: number;
    index: number;
    made: number;
    nextTick: number;
    andOne: boolean;
};
type ReboundState = {
    shooterId: number;
    shotType: ShotType;
    offenseTeam: TeamSide;
    secondChance: boolean;
    fastBreak: boolean;
    resolveTick: number;
    x: number;
    y: number;
};
export declare const shotActionNameOf: (shotType: ShotType) => string;
export declare const overallRating: (p: SimPlayer) => number;
export declare class MatchSimulation {
    opts: MatchOptions;
    cfg: SportConfig;
    rng: Rng;
    log: EventLog;
    policy: MatchPolicy;
    fallbackPolicy: MatchPolicy;
    players: SimPlayer[];
    teamStats: [TeamStats, TeamStats];
    score: [number, number];
    scoreByPeriod: Array<[number, number]>;
    foulsByPeriod: [number[], number[]];
    teamFouls: [number, number];
    period: number;
    clock: number;
    shotClock: number;
    possession: TeamSide;
    tick: number;
    finished: boolean;
    overtimes: number;
    trajectory: TrajectoryFrame[];
    trajectoryMode: TrajectoryMode;
    injuries: InjuryReport[];
    teamFoulsFlag: [boolean, boolean];
    possStartedTick: number;
    possElapsed: number;
    plannedShotAt: number;
    plannedZone: ShotType;
    handlerPid: number | null;
    lastPasserId: number | null;
    secondChance: boolean;
    fastBreak: boolean;
    ballX: number;
    ballY: number;
    ballZ: number;
    ballVx: number;
    ballVy: number;
    ballVz: number;
    ballMode: BallMode;
    holderId: number | null;
    flight: FlightInfo | null;
    passTarget: number | null;
    passArriveTick: number;
    freeThrows: FreeThrowState | null;
    rebound: ReboundState | null;
    moveIntents: Record<number, MoveIntent>;
    lastDecisionTick: number;
    lastMoveTick: number;
    lastSubTick: number;
    decisions: number;
    policyFallbacks: number;
    subWindowCounter: number;
    pointsInPaint: [number, number];
    fastBreakPoints: [number, number];
    secondChancePoints: [number, number];
    benchPoints: [number, number];
    leadChanges: number;
    ties: number;
    largestLead: [number, number];
    lastLeader: number;
    lastScoreSum: number;
    needsDecision: boolean;
    periodStartScore: [number, number];
    passCount: number;
    started: boolean;
    lastInjuryCheckTick: number;
    /** Contraintes tactiques actives (J8), fournies via MatchOptions.tactic. */
    tacticConstraints: TacticConstraints | null;
    constructor(opts: MatchOptions);
    /** Blessures en cours de match (hazard par joueur et par minute). */
    private maybeInjure;
    private commitShotClockViolation;
    /** Agregation des statistiques d'equipe a partir des statistiques joueurs. */
    private aggregateTeamStats;
    private buildRoster;
    /** Objectif de minutes par joueur (somme = 5 x duree du match). */
    private rotationTargets;
    run(): MatchResult;
    /** Avance de `n` ticks (utilise par le rendu temps reel). */
    advanceTicks(n: number): void;
    startGame(): void;
    private placeForTip;
    private advanceTick;
    private policyPlayers;
    private attackHoopNow;
    private ownHoopNow;
    /** Appariement defense : tri par taille puis par pid (deterministe). */
    private matchupCache;
    private currentMatchups;
    private currentSpots;
    /**
     * Plan de possession : cible du porteur selon la zone visee, emplacements de
     * spacing, appariements defensifs. Recalcule a chaque nouvelle possession.
     */
    private buildPossessionPlan;
    /** Point de tir vise par zone (spec section 6). */
    private zoneTarget;
    private refreshMovement;
    private integratePlayers;
    private buildView;
    private computeActionMask;
    private maybeDecide;
    /** Nombre d'erreurs d'inference rapportees par la politique (0 si aucune). */
    private countInferenceErrors;
    private policyStartMs;
    private policyEndMs;
    /** Horloge injectable : en simulation, elle est neutralisee (determinisme). */
    nowMs(): number;
    clockSource: (() => number) | null;
    private registerFallback;
    private shotTypeFromDistance;
    private findPlayer;
    private contestLevel;
    startPossession(team: TeamSide, reason: string, shotClockReset?: number): void;
    private plannedShotAtRange;
    private pickHandler;
    private pickZone;
    private executeShot;
    private registerMakeFieldGoal;
    private registerMiss;
    private nearestDefender;
    private pickAssist;
    private executePass;
    private commitTurnover;
    private commitNonShootingFoul;
    private commitFoul;
    private foulOut;
    private setupFreeThrows;
    private updateFreeThrows;
    private updateBall;
    private resolveShot;
    private startRebound;
    private startLooseBall;
    private updateRebound;
    private bestRebounder;
    private changePossession;
    private applyPoints;
    private endPeriod;
    private finish;
    private maybeSubstitute;
    private rotateTeam;
    private substitute;
    private finalize;
    private extras;
    currentFrame(): TrajectoryFrame;
    /** Statistiques agregees, utilisees par le harnais de calibration. */
    summary(): {
        score: [number, number];
        teams: Array<{
            pts: number;
            fga: number;
            fg: number;
            tp: number;
            tpa: number;
            ft: number;
            fta: number;
            orb: number;
            drb: number;
            ast: number;
            stl: number;
            blk: number;
            tov: number;
            pf: number;
            poss: number;
        }>;
        ticks: number;
    };
}
export declare const simulateMatch: (opts: MatchOptions) => MatchResult;
export {};
