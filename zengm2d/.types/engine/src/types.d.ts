/** Types partages du moteur (spec sections 8, 9, 10, 13). */
import type { EngineAttributes } from "./attributes.ts";
import type { MatchEvent } from "./events.ts";
import type { CoverageKind } from "./defensiveProfile.ts";
import type { ZoneKey } from "./possessionMemory.ts";
import type { SportConfig } from "./sportConfig.ts";
export type TeamSide = 0 | 1;
export type PlayerInjury = {
    gamesRemaining: number;
    playingThrough?: boolean;
};
export type PlayerInput = {
    pid: number;
    name: string;
    pos?: string;
    jerseyNumber?: number;
    /** 15 ratings ZenGM, ordre RATINGS de src/common/constants.basketball.ts */
    ratings: number[];
    injury?: PlayerInjury;
    /** Bonus/malus externe (forme, fatigue) : multiplicateur 0.9 - 1.1 */
    formFactor?: number;
};
export type TeamInput = {
    tid: number;
    abbrev: string;
    name?: string;
    players: PlayerInput[];
};
export type PlayerStats = {
    min: number;
    pts: number;
    fg: number;
    fga: number;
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
    plusMinus: number;
};
export type TeamStats = {
    pts: number;
    fg: number;
    fga: number;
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
};
export type PlayerRatingStats = {
    pts: number;
    ast: number;
    reb: number;
};
export type BoxScorePlayer = PlayerStats & {
    pid: number;
    name: string;
    pos: string;
    jerseyNumber: number;
    injured: boolean;
    injuryGamesRemaining: number;
    startedGame: boolean;
    gameScore: number;
};
export type BoxScoreTeam = TeamStats & {
    tid: number;
    abbrev: string;
    name: string;
    players: BoxScorePlayer[];
    foulsByPeriod: number[];
};
export type AdvancedTeamStats = {
    poss: number;
    ortg: number;
    drtg: number;
    netRtg: number;
    pace: number;
    eFgPct: number;
    tsPct: number;
    tovPct: number;
    orbPct: number;
    astPct: number;
    ftr: number;
    threePar: number;
    ptsPerPoss: number;
};
export type AdvancedStats = {
    teams: [AdvancedTeamStats, AdvancedTeamStats];
    fourFactors: [
        {
            eFgPct: number;
            tovPct: number;
            orbPct: number;
            ftr: number;
        },
        {
            eFgPct: number;
            tovPct: number;
            orbPct: number;
            ftr: number;
        }
    ];
    leadChanges: number;
    ties: number;
    largestLead: [number, number];
    pointsInPaint: [number, number];
    fastBreakPoints: [number, number];
    secondChancePoints: [number, number];
    benchPoints: [number, number];
};
export type TrajectoryPlayer = {
    pid: number;
    team: TeamSide;
    x: number;
    y: number;
    vx: number;
    vy: number;
    jersey: number;
    state: string;
    /**
     * Reserve d'effort [0..100] a cet instant. Purement descendante : elle ne
     * revient jamais dans la simulation (le hash du match ne la couvre pas), elle
     * sert au rendu pour que la fatigue se voie — foulee plus courte, moins de
     * monte-du-corps, torse en avant, respiration plus forte a l'arret.
     */
    stamina: number;
    /**
     * Telemetrie corporelle (observation seule, hors simHash) : geste en cours et
     * hauteur de saut, pour que le rendu distingue un tir, une passe et une course.
     * Schema additif : les trajectoires enregistrees avant 1.15.0 n'en portent pas.
     * 1.27.0 : `FREE_THROW` (tireur de lancer franc) et `shotType` (type de tir,
     * pour distinguer layup / jumper / trois points cote rendu).
     */
    action?: "SHOOT" | "PASS" | "RECEIVE" | "REBOUND" | "FREE_THROW";
    /** Type du tir en cours (present avec `action === "SHOOT"`), 1.27.0. */
    shotType?: "atRim" | "lowPost" | "midRange" | "threePointer" | "putBack" | "tipIn";
    /** Avancement du geste [0..1] (release -> arrivee). */
    actionProgress?: number;
    /** Hauteur du saut (m), 0 au sol (tir, rebond). */
    jumpZ?: number;
    /**
     * Orientation du corps (radians, 0 = +x) distincte de la vitesse : un
     * defenseur qui glisse lateralement ou recule regarde le ballon ; le porteur
     * regarde le panier. Absente pour les autres joueurs (le rendu suit alors la
     * direction du deplacement).
     */
    facing?: number;
};
export type TrajectoryFrame = {
    tick: number;
    gameClock: number;
    period: number;
    score: [number, number];
    possession: TeamSide | null;
    shotClock: number;
    clockFrozen: boolean;
    players: TrajectoryPlayer[];
    ball: {
        x: number;
        y: number;
        z: number;
        holderId: number | null;
    };
};
export type SimulationPerformance = {
    simMs: number;
    ticks: number;
    decisions: number;
    fallbacks: number;
    policyMs: number;
};
export type MatchOptions = {
    seed: string;
    home: TeamInput;
    away: TeamInput;
    config?: SportConfig;
    policy?: any;
    /**
     * Politiques par camp (entrainement/evaluation head-to-head). Par defaut les
     * deux camps utilisent `policy`. Le mouvement collectif (`move`) reste orchestre
     * par la politique du camp en possession — il est partage et deterministe
     * (spec J4), donc identique d'une politique a l'autre en pratique.
     */
    policyHome?: any;
    policyAway?: any;
    fallbackPolicy?: any;
    /** "none" (defaut) | "full" | nombre = ne garder qu'une frame sur n ticks */
    recordTrajectory?: "none" | "full" | number;
    /**
     * Calcule le vecteur de features a chaque point de decision. Desactive par
     * defaut (cout inutile en simulation pure) ; obligatoire pour generer un
     * dataset d'apprentissage.
     */
    recordFeatures?: boolean;
    league?: {
        lid?: number;
        season?: number;
        gid?: number;
        day?: number;
        phase?: number;
    };
    /** Contraintes tactiques issues de la vue tactique (spec J8). */
    tactic?: import("./tacticConstraints.ts").TacticConstraints;
    /**
     * Tactiques d'equipe (moteur 1.18.0), par camp. Neutre si absent : le
     * comportement d'un match sans tactiques est identique a la baseline.
     */
    tactics?: {
        home?: import("./tactics.ts").TeamTactics;
        away?: import("./tactics.ts").TeamTactics;
    };
    /**
     * Blessures : probabilite par joueur et par minute de jeu. Par defaut la
     * valeur calibree de `TUNING.injuryPerPlayerMinute` ; permettre de la
     * surcharger laisse l'appelant (ZenGM) appliquer son propre reglage.
     */
    injuryPerPlayerMinute?: number;
    engineVersion?: string;
    modelVersion?: string;
    neutralSite?: boolean;
    /** Temps-morts disponibles par equipe (defaut : 2, comme ZenGM). */
    timeoutsPerTeam?: number;
    /**
     * Commandes de coaching programmees (temps-morts, changements de tactiques
     * en direct). Appliquees a leur tick moteur dans l'ordre de la liste ; sans
     * commande, le comportement est identique a la baseline.
     */
    coaching?: import("./coaching.ts").CoachingCommand[];
};
export type InjuryReport = {
    pid: number;
    team: TeamSide;
    kind: string;
    gamesRemaining: number;
    newThisGame: boolean;
};
export type MatchResult = {
    schema: "zengm2d.match.v1";
    seed: string;
    engineVersion: string;
    modelVersion: string;
    policyId: string;
    policyVersion: string;
    policyFallbacks: number;
    score: [number, number];
    scoreByPeriod: Array<[number, number]>;
    overtimes: number;
    events: MatchEvent[];
    boxScore: {
        teams: [BoxScoreTeam, BoxScoreTeam];
        overtimes: number;
        scoreByPeriod: Array<[number, number]>;
    };
    advancedStats: AdvancedStats;
    /**
     * Plans de possession joues, dans l'ordre : ce que chaque camp a voulu jouer
     * et ce que ca lui a rapporte. Champ de lecture (style d'equipe, audit du GM),
     * hors `simHash` — il ne change pas l'identite d'un rejeu.
     */
    possessionPlan: {
        team: TeamSide;
        zone: ZoneKey;
        screened: boolean;
        /** Couverture decidee par la defense sur l'ecran (null hors PnR). */
        coverage: CoverageKind | null;
        /** Nee d'une contre-attaque ? */
        transition: boolean;
        /** Planifiee dans les deux dernieres minutes (clutch) ? */
        clutch: boolean;
        /** Prolongee par un rebond offensif ? */
        extended: boolean;
        points: number;
    }[];
    /**
     * Profil des deux defenses, appris des possessions jouees. Lecture seule :
     * hors `simHash`, donc sans effet sur l'identite d'un rejeu.
     */
    defensiveProfiles: [Record<string, unknown>, Record<string, unknown>];
    injuries: InjuryReport[];
    trajectory?: TrajectoryFrame[];
    trajectoryMode: string;
    simHash: string;
    performance: SimulationPerformance;
    config: {
        sport: string;
        periodSeconds: number;
        foulOutLimit: number;
        shotClock: number;
    };
};
export type SimPlayer = {
    pid: number;
    team: TeamSide;
    idx: number;
    name: string;
    pos: string;
    jersey: number;
    attrs: EngineAttributes;
    ratings: number[];
    x: number;
    y: number;
    vx: number;
    vy: number;
    onCourt: boolean;
    playedThisGame: boolean;
    startedGame: boolean;
    fouls: number;
    injured: boolean;
    injuryGamesRemaining: number;
    secondsPlayed: number;
    secondsThisStint: number;
    staminaNow: number;
    stat: PlayerStats;
    targetX: number;
    targetY: number;
    role: string;
    state: string;
    rotationTarget: number;
};
