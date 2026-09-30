import { EventLog } from "./events.ts";
import { PossessionMemory, type ZoneKey } from "./possessionMemory.ts";
import type { MatchPolicy, MoveIntent } from "./policy/policy.ts";
import { DefensiveProfile, type CoverageKind } from "./defensiveProfile.ts";
import { Rng } from "./rng.ts";
import { type ShotType } from "./shooting.ts";
import { type SportConfig } from "./sportConfig.ts";
import { type TacticConstraints } from "./tacticConstraints.ts";
import { type TrajectoryMode } from "./trajectory.ts";
import type { InjuryReport, MatchOptions, MatchResult, SimPlayer, TeamSide, TeamStats, TrajectoryFrame } from "./types.ts";
/**
 * Version du comportement du moteur. Un rejeu est une RE-SIMULATION a partir du
 * descripteur : toute modification qui change le deroulement d'un match (decisions,
 * mouvement, physique, regles) doit la faire monter, sinon `checkReplayable` laisse-
 * rait rejouer un match qui ne correspond plus a son box score enregistre.
 * 1.1.0 : coupes sans ballon et reaction defensive (`policy/movement.ts`) +
 * constantes statistiques re-calibrees qui en decoulent.
 * 1.2.0 : ecran sans ballon (poseur qui s'etablit et tient, coureur qui double
 * l'epaule) — un rejeu enregistre sous 1.1.0 ne se re-simule plus a l'identique.
 * 1.3.0 : spacing reel — carte des spots refaite sur le demi-terrain NBA, affecta-
 * tion maximin (`widestSpotSubset`), « clear out » du couloir du porteur, frein a
 * l'arrivee et separation des corps par pas borne (`physics.ts`). Les trajectoires
 * changent, donc les decisions et la boite de stats aussi.
 * 1.4.0 : le talent compte pour de vrai au rebond et sur les interceptions. Le
 * cote qui capte le rebond depend de la force relative des deux cinq (avant : un
 * constant, donc `reb` etait decoratif) et le credit d'interception est pondere
 * par `stealing` parmi les defenseurs a portee (avant : toujours le plus proche).
 * 1.5.0 : la reussite d'une passe devient une loi multiplicative sur le taux
 * d'echec (`passFailProbability`). L'additive composait un ratio de 12x sur ~210
 * passes par match : `pss` etait le rating le plus puissant du moteur.
 * 1.6.0 : la fatigue est consommee. `staminaNow` se vidait sans lecteur depuis la
 * version 1.0 et sans recuperation ; le solde borne desormais l'acceleration
 * (`physics.fatigueMultiplier`) et le banc rend de la stamina. `endu` passe de
 * 0,0 % d'effet mesure a un effet reel.
 * 1.7.0 : la courbe de fatigue devient convexe (`attributes.FATIGUE_CURVATURE`)
 * et elle cote aussi l'adresse (`shooting.FATIGUE_SHOOT_PENALTY`) : un joueur
 * vide doit etre moins efficace, pas seulement moins rapide.
 * 1.9.0 : schema v3 cote politique — l'action PASS est eclatee en PASS_TO_0..3
 * (le modele choisit le destinataire ; le masque porte un slot par coequipier)
 * et le vecteur de features gagne la stamina courante. L'evenement SHOT
 * journalise enfin `shooterRatingFor(shotType)` au lieu de `midShooting` pour
 * tous les tirs. Aucun changement de deroulement pour l'heuristique (memes
 * decisions, memes events de jeu) : seul le journal (payload SHOT) change,
 * donc le hash change et la version monte.
 * 1.10.0 : deux corrections de deroulement, constatees en analyse navigateur :
 * (a) les defenseurs se placaient entre leur homme et `ownHoop` — le panier
 * que l'ATTAQUE defend, a l'autre bout — donc du mauvais cote de leur homme
 * (~50 % des defenseurs restaient dans leur moitie en possession installee,
 * mediane 4 m du porteur) ; la cible est desormais le panier ATTAQUE
 * (`view.hoop`), ecrans et aide inclus ;
 * (b) apres un panier marque, le ballon teleportait chez l'engageur adverse a
 * l'arrivee du vol : une phase de chute filet (mode "drop", horloge arretee,
 * TUNING.madeDropTicks) le fait franchir l'arceau avant la remise en jeu.
 * Les contestations se resserrent : recalibration obligatoire (spec 15).
 * 1.11.0 : le plan de possession a une memoire. `pickZone` (tirage sur les priors
 * de ligue, identique pour les 30 equipes et sans souvenir du resultat precedent)
 * est remplace par un choix conditionne — priors × facteurs centres sur 0 (talent
 * du cinq en place, points/possession rapportes par la zone pour CE soir avec
 * plafond et montee en confiance, ecart de score en fin de match, identite stable
 * par `tid`) — voir `possessionMemory.ts`. Le mouvement est intact, le nombre de
 * tirages RNG par possession aussi. Les decisions changent : un rejeu est une
 * re-simulation, et la calibration 200 matchs doit etre relue.
 * 1.12.0 : la DEFENSE choisit sa couverture sur ecran — drop / switch / glace —
 * sur prior de ligue x tilt d'identite par franchise, avec une regle de geometrie
 * (on ne glace pas un pick central, `ICE_MIN_OFF_AXIS_M`). Le drop seul existait
 * (6 520 possessions observees, switch et glace a zero) ; les trois placements
 * sont desormais joues et ont leur grade dans la grammaire des roles du rendu.
 * 1.12.1 : ce choix est pilote par la MEMOIRE DEFENSIVE en plus de l'identite —
 * chaque defence renforce la couverture qui lui concede le moins par rapport a ce
 * que CE plan concede en ligue, plafonne a ±0,12 de log (abaisse de 0,3 : a 0,3 le
 * test d impact d attribut `passe` passait sous son plancher — une defense qui
 * aurait trouve la solution parfaite serait aussi previsible, donc exploitable).
 * La boucle attaque -> resultat -> observation -> adaptation defensive est fermee
 * cote defense. Un tirage RNG par possession comme avant ; les matchs divergent,
 * un rejeu est une re-simulation, calibration 200 matchs relue aux deux politiques.
 * 1.13.0 : l'ATTAQUE lit le profil adverse. Un plan de possession est favore par
 * ce que CETTE defense concede sur ce plan (ecart a l'ancre du plan, credit par
 * volume observe, plafond ±0,18 de log — abaisse de 0,3 : a 0,3 les vols de balle
 * sortent de la bande de realisme et le pts/possession derape hors tolerance) : la
 * boucle attaque↔defense devient bidirectionnelle. Facteur unique ajoute a ce
 * palier — `transitionBias` reste calcule et non consomme, pour que la calibration
 * n'impute qu'une loi.
 */
export declare const ENGINE_VERSION = "1.13.0";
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
    /**
     * Melange de couvertures sur ecran (moteur 1.12.0). CHOIX de conception, pas une
     * mesure : le moteur ne jouait que drop (6 520 possessions observees, switch et
     * ice a zero). La mesure qui compte est le volume reel produit et le
     * points/possession concede PAR couverture, lus par `tools/defensive-profile.mjs`.
     */
    coveragePriors: {
        drop: number;
        switch: number;
        ice: number;
    };
    zonePriors: {
        threePointer: number;
        atRim: number;
        lowPost: number;
        midRange: number;
    };
    /**
     * Plan de possession conditionne (`possessionMemory.ts`) : le choix de zone
     * multiplie les priors ci-dessus par des facteurs centres sur 0 — talent du
     * cinq en place, ce que la zone rapporte a CETTE equipe ce soir, fin de match,
     * identite stable. A niveau moyen et sans historique, on retombe sur les priors.
     */
    planMemory: {
        /**
         * Rendement de ligue de CHAQUE plan, en points par possession — l'ancre a
         * laquelle la memoire compare (mesure 40 matchs, 9 384 possessions, moteur
         * 1.11.0). Sans elle, la memoire favorise les plans deja rentables.
         */
        baselinePoints: {
            threePointer: number;
            atRim: number;
            lowPost: number;
            midRange: number;
        };
        /** Log-facteur par 40 points d'ecart de moyenne d'attribut a 60. */
        fitGain: number;
        /** Plafond du total des facteurs : au-dela, une equipe est previsible. */
        totalClip: number;
        /** Dernieres 2 minutes reglees par le score. */
        lateClockSeconds: number;
        /** Tilt de style par equipe, stable tout au long du match. */
        identityGain: number;
        /**
         * Ancres du profil adverse (`defensiveProfile.ts`). Les rendements par plan sont
         * ceux de `baselinePoints` ci-dessus, mesures sur 9 384 possessions. Les trois
         * autres (place, transition, prolongation, couverture) sont mesurees sur 60 matchs,
         * 21 000 possessions, par `tools/defensive-profile.mjs`. Le capteur n'est
         * encore consomme nulle part : ces valeurs ne servent qu'a semer les EWMA et a
         * rendre le journal lisible. Une preference de matchup lue sans ancre propre
         * comparait une zone au melange global — l'erreur deja commise cote memoire
         * (cercle favorise de +2,9 pt sans rien avoir observe).
         */
        profileAnchors: {
            zone: {
                threePointer: number;
                atRim: number;
                lowPost: number;
                midRange: number;
            };
            coverage: {
                drop: number;
                switch: number;
                ice: number;
            };
            transition: number;
            set: number;
            extended: number;
        };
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
    /**
     * Chute du ballon apres un panier marque (ticks, horloge arretee) : il
     * franchit l'arceau visuellement avant la remise en jeu adverse, au lieu
     * de teleporter chez l'engageur des l'arrivee du vol.
     */
    madeDropTicks: number;
    /**
     * Passes par possession avant que le masque ne ferme l'option (mesure : la
     * version cappee a 2 donnait un mur artificiel — 988/1128 possessions a
     * EXACTEMENT 2 passes, zero au-dela, 1,81 passe/possession contre ~2,4 en
     * NBA avec une longue queue). 5 laisse respirer la circulation de balle
     * tout en gardant le plan de rythme (plannedShotAt) comme garde-fou.
     */
    maxPassesPerPossession: number;
    /**
     * Part des possessions qui planifient un ecran sur ballon (PnR). Tire au
     * plan de possession (canal "poss", deterministe par match) : le mouvement
     * reste deterministe, seule l'existence du plan est aleatoire. Cible
     * ~25-30 % : ordre de grandeur des possessions NBA finissant en action
     * pick-and-roll (Synergy).
     */
    ballScreenRate: number;
    /**
     * Delai (ticks, 60/s) pendant lequel le RECEVEUR d'une passe ne peut pas
     * repasser : il sonde, son defenseur le ferme, puis il decide. Sans lui, la
     * balle ping-pongs entre les spots (4,3 passes/possession mesurees, mur au
     * cap) — catch-and-pass a chaque reception, aucun systeme lisible.
     * 132 ticks = 2,2 s : cadence d'un vrai swing (recale : a 1,5 s le cap mordait encore).
     */
    passCooldownTicks: number;
    offensiveReboundBase: number;
    /**
     * Sens avec lequel la force relative des deux cinq sur le parquet deplace le
     * partage offensif/defensif du rebond. 0.35 fait passer la part offensive de
     * 0,229 a 0,253 pour un equipage a 90 contre un a 60 — ordre de grandeur de
     * l'etalement reel des OR% d'equipe (~0,18 a ~0,27). Mesure avec
     * `tools/sensitivity.mjs`, pas au juger.
     */
    reboundSkillLever: number;
    /** Bornes de raison : aucun equipage ne domine au point de vider la raquette. */
    reboundSkillFloor: number;
    reboundSkillCeil: number;
    /**
     * Part des rebonds non credites a un joueur (rebond d'equipe, balle morte) :
     * cale les rebonds individuels sur les references de ligue.
     */
    deadBallReboundRate: number;
    /**
     * Probabilite qu'une perte de balle soit creditee a un intercepteur. Monte
     * avec le mouvement defensife reel (talonnage des coupes, aide cote faible) :
     * les defenseurs sont plus souvent en deplacement au moment de la faute de
     * main, donc personne n'est a portee de balle (`pickStealer`) et la balle
     * morte echappe au credit. A re-mesurer avec toute evolution de
     * `policy/movement.ts`.
     */
    stealCreditRate: number;
    /** Portee (m) d'une interception : au-dela, aucun defenseur ne peut etre credite. */
    stealRadius: number;
    /**
     * Part de `stealing` dans le choix de l'intercepteur, le reste allant a la
     * proximite. 0.6 laisse un voleur a 90 battre un mollasson a 20 deux fois plus
     * souvent a distance egale, sans jamais faire gagner un grand bras a 5 m.
     */
    stealSkillLever: number;
    /**
     * Portee de lecture par point de `stealing` : un voleur d'elite intercepte
     * des couloirs PLUS LARGES (grandes mains, anticipation), un mollasson ne
     * couvre que son corps. 0,8 => portee x1,36 a 95, x0,84 a 25. Recale apres
     * l'ouverture du jeu de passe : a portee fixe, la proximate dominait
     * systematiquement et le test d'atution (elite >= 1,5x par minute) ne
     * passait plus — le credit revenait au plus proche, pas au plus adroit.
     */
    stealReachSkill: number;
    /**
     * Taux d'echec d'une passe, loi multiplicative (`passFailProbability`).
     * L'ancienne loi ajoutait des points de pourcentage absolus a une base de
     * 0,966 : composee sur les ~210 passes d'un match et plafonnee a 0,995 en haut
     * de l'echelle, elle donnait un ratio d'echec de 12,1x entre un cinq a 20 et un
     * cinq a 90 en `pss`, soit un etalement de TO% de 2,31x — les deux tiers des
     * balles perdues du premier sortaient de ses passes manquees, et `pss`
     * devenait le rating le plus puissant du moteur (pts +13,6 %, fta +28,6 %).
     * Ici le talent deplace le taux d'echec lui-meme : ratio de 2,6x par passe,
     * 1,28x sur les balles perdues du match (1,17x seulement sur un ecart realiste
     * 45<->75), a moyenne constante (mesures `tools/sensitivity.mjs`).
     */
    passFailBase: number;
    passFailSkill: number;
    passPressureCost: number;
    assistRate: number;
    madeBasketStoppageSeconds: number;
    decisionIntervalTicks: number;
    moveRefreshTicks: number;
    /**
     * Fatigue, en points de stamina par seconde. `staminaNow` se vidait depuis la
     * version 1.0 sans jamais etre lu nulle part, et sans recuperation : les deux
     * a la fois. Depuis 1.6.0, le solde restant borne l'acceleration
     * (`physics.fatigueMultiplier`), et le banc rend de la stamina. Regles : le
     * drain est inverse de `endu`, la recovery ne l'est PAS (un joueur peu adroit
     * a l'effort ne doit pas recuperer plus vite qu'un joueur enduranti).
     */
    staminaDrainBase: number;
    staminaDrainEndu: number;
    staminaRecoveryBase: number;
    staminaRecoveryEndu: number;
    injuryPerPlayerMinute: number;
    substitutionWindowSeconds: number;
    contestDistance: number;
    fastBreakSeconds: number;
};
/**
 * Part de rebond offensif selon la force de rebond moyenne (`attrs.rebounding`)
 * des deux cinq sur le parquet. A egalite, on retrouve exactement
 * `TUNING.offensiveReboundBase`, qui est l'ancre moyenne ligue deja calibree.
 */
export declare const reboundOffensiveRate: (offenseRebounding: number, defenseRebounding: number) => number;
/**
 * Probabilite qu'une passe soit manquee. `passing` 0..100, `pressure` 0..1
 * (proximite du defenseur a l'emission), `dist` en metres. Le talent multiplie le
 * taux d'echec de base au lieu de deplacer des points absolus : compose sur ~210
 * passes par match, un terme additif meme petit devient un etalement de plusieurs
 * facteurs (voir le commentaire de `TUNING.passFailBase`).
 */
export declare const passFailProbability: (passing: number, pressure: number, dist: number) => number;
type StealCandidate = {
    x: number;
    y: number;
    attrs: {
        stealing: number;
    };
};
export declare const pickStealer: <T extends StealCandidate>(defenders: T[], x: number, y: number, rng: Rng) => T | null;
type BallMode = "held" | "pass" | "shot" | "loose" | "dead" | "drop";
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
    /** Marqueur et position au release : le MAKE n'est journalise qu'a l'arrivee. */
    defenderId?: number;
    releasePos?: [number, number, number];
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
    /** Politiques par camp ; null = la politique principale `policy` decide. */
    private policyHome;
    private policyAway;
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
    /** Tick de la derniere passe jouee : cadence le swing (delai de respiration). */
    lastPassTick: number;
    /** Ecran sur ballon planifie pour la possession en cours (PnR). */
    ballScreenPlanned: boolean;
    /** Memoire de possession par camp : ce que chaque zone rapporte ICI, ce soir. */
    possessionMemory: [PossessionMemory, PossessionMemory];
    /** Score au debut de la possession de chaque camp (la difference = points marques). */
    possessionStartScore: [number, number];
    /** Une possession a-t-elle deja ete planifiee (le tip-off ne se solde pas). */
    possessionLive: boolean;
    /** Tilt de style par camp, stable sur tout le match. */
    teamIdentity: [Record<ZoneKey, number>, Record<ZoneKey, number>];
    /** Tilt de couverture par camp (defense), independant de l'identite offensive. */
    coverageIdentity: [
        Record<CoverageKind, number>,
        Record<CoverageKind, number>
    ];
    /** Profil de chaque defense, vu par l'attaque d'en face (observation seule). */
    defensiveProfiles: [DefensiveProfile, DefensiveProfile];
    /** Couverture decidee sur l'ecran de la possession en cours ; null hors PnR. */
    coveragePlanned: CoverageKind | null;
    /** La possession en cours est-elle nee d'une contre-attaque ? */
    possessionWasTransition: boolean;
    /**
     * L'ecran sur ballon VouLU par le plan de possession. `ballScreenPlanned` est
     * remise a false des que le tir part (`resolveShot`), ce qui ferait passer une
     * possession Ecrannee pour non ecrannee au reglement : le journal et le profil
     * ont besoin de l'intention, pas de l'etat rez.
     */
    possessionScreenPlanned: boolean;
    /** Journal des plans de possession joues (lecture du style, pas du hash). */
    possessionPlan: {
        team: TeamSide;
        zone: ZoneKey;
        screened: boolean;
        coverage: CoverageKind | null;
        transition: boolean;
        extended: boolean;
        points: number;
    }[];
    /** Fin de la chute filet apres panier (mode "drop") ; null sinon. */
    dropEndTick: number | null;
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
    /** Politique qui decide pour un camp (0 = domicile). Defaut : `this.policy`. */
    private policyFor;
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
    /** Nombre d'erreurs d'inference rapportees par une politique (0 si aucune). */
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
    /**
     * Plan de possession : engageur, instant de tir vise, zone, ecran sur ballon.
     *
     * L'ordre des tirages est celui de l'ancien code en double (un par bloc) :
     * meme canal RNG, meme suite de consommation, pour qu'un match avant/apres
     * reste comparable et que la recalibration ne lise que le changement de loi.
     */
    private planPossession;
    /**
     * Solde la possession qui s'acheve dans la memoire du camp sortant.
     *
     * Une possession = jusqu'a ce que le ballon change de camp ; un rebond
     * offensif relance un plan mais solde le precedent avec les points deja marques,
     * ce qui est le signal voulu (une attaque qui obtient un 2e chance gagne).
     */
    private flushPossession;
    /**
     * Pourquoi cette zone, maintenant : talent du cinq en place, ce que la zone a
     * rapporte a cette equipe ce soir, score en fin de match, identite stable.
     *
     * Chaque terme est un LOG-facteur centre sur 0 et le total est plafonne : un
     * cinq moyen sans historique retombe sur les priors de ligue, et aucune
     * reussite passagere ne transforme l'equipe en automate previsible.
     */
    private zoneLogFactors;
    private executeShot;
    private registerMakeFieldGoal;
    private registerMiss;
    private nearestDefender;
    /** Defenseurs sur le parquet face a `near`, credit d'interception a la cle. */
    private pickInterceptor;
    /**
     * Interception d'une passe manquee : le vol se joue sur le COULOIR
     * passeur -> receveur, pas autour du passeur. Un defenseur qui lit la
     * ligne (portee de lecture par `stealing`, cf. stealReachSkill) peut
     * intercepter en plein couloir ; le defenseur du passeur reste naturallement
     * eligible (le couloir part de lui). Attribution seulement : les totaux
     * d'equipe ne changent pas, seul le credit se deplace vers les lecteurs de
     * ligne — avant, la proximalite au passeur dominait systematiquement et le
     * talent de voleur ne filtrait plus (garde par le test d'attribution).
     */
    private pickLaneInterceptor;
    /** Force de rebond moyenne du cinq en jeu (0..100, 50 si rien sur le parquet). */
    private unitRebounding;
    /** Points de stamina perdus par seconde de jeu. */
    private staminaDrain;
    /** Points de stamina repris par seconde sur le banc. */
    private staminaRecovery;
    private pickAssist;
    private executePass;
    private commitTurnover;
    private commitNonShootingFoul;
    private commitFoul;
    private foulOut;
    private setupFreeThrows;
    private updateFreeThrows;
    private updateBall;
    /**
     * Chute filet apres un panier marque : le ballon continue sa physique depuis
     * l'arceau (il franchit le cercle et rebondit sous le panier) pendant que
     * l'horloge est arretee ; la remise en jeu adverse n'intervient qu'a la fin.
     * Sans elle, le ballon disparaissait au plan de l'arceau pour reapparaitre
     * chez l'engageur : le spectateur ne voyait jamais le panier rentrer.
     */
    private startMadeDrop;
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
