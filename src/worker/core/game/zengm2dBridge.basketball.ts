/**
 * Pont ZenGM -> moteur 2D zengm2d, basket (spec zengm2d sections 9.4 et 12).
 *
 * `getResult()` de `play.ts` construit un `GameSim` natif. Ce module fournit une
 * alternative : le meme match est simule par le moteur 2D deterministe de
 * `zengm2d/`, a partir des memes equipes (celles de `loadTeams`), et renvoie un
 * `GameResults` consomme sans changement par `writePlayerStats`,
 * `writeTeamStats` et `writeGameStats`.
 *
 * Choix de fidelite, verifies contre `GameSim.basketball` :
 *  - les objets equipe/joueur recus sont clones et leur `stat` (initialise par
 *    `loadTeams` avec toutes les cles de `stats.raw`) est rempli : aucune cle
 *    attendue ailleurs dans le worker ne manque, les non mesurees restent a 0 ;
 *  - `min` equipe = somme des minutes des joueurs (comme `recordStat`) ;
 *  - `ptsQtrs` = points par periode (indispensable au box score) ;
 *  - le +/- est ecrit dans `pm` (nom natif), pas `plusMinus` ;
 *  - les splits de tir (AtRim/LowPost/MidRange) sont deduits des evenements
 *    MAKE/MISS (hors lancers francs) puis reconcilies sur les totaux du box
 *    score du moteur, qui font autorite (une faute sur tir manque produit un
 *    evenement MISS sans FGA compte) ;
 *  - une blessure signalee par le moteur positionne `newInjury`, la cle que lit
 *    `writePlayerStats` pour appliquer la blessure ; la duree reste decidee par
 *    le modele de blessures de ZenGM, comme avec le moteur natif ;
 *  - un match regarde en direct recoit aussi le play-by-play natif (texte +
 *    canal `stat`) traduit depuis le moteur 2D, et un descripteur de rejeu pour
 *    la visionneuse 2D (`zengm2d`, voir `src/common/zengm2dReplay.basketball.ts`).
 */
import { buildPlayByPlay } from "./zengm2dPlayByPlay.basketball.ts";
import { MatchSimulation } from "../../../../zengm2d/engine/src/simulation.ts";
import { UnreplayableMatchError } from "../../../../zengm2d/engine/src/errors.ts";
import {
	NBA_CONFIG,
	type SportConfig,
} from "../../../../zengm2d/engine/src/sportConfig.ts";
import type {
	MatchOptions,
	MatchResult,
	PlayerInput,
	TeamInput,
} from "../../../../zengm2d/engine/src/types.ts";
import type { CoachingCommand } from "../../../../zengm2d/engine/src/coaching.ts";
import {
	createPolicy,
	selectionForPolicyId,
} from "../../../../zengm2d/engine/src/policy/selection.ts";
import type { MatchPolicy } from "../../../../zengm2d/engine/src/policy/policy.ts";
import type { Zengm2dReplayDescriptor } from "../../../common/zengm2dReplay.basketball.ts";
import type { TeamTactics } from "../../../common/tactics.ts";
import { PHASE } from "../../../common/constants.ts";
import { defaultGameAttributes } from "../../../common/defaultGameAttributes.ts";
import type { GameResults } from "../../../common/types.ts";
import { unwrapGameAttribute } from "../../../common/unwrapGameAttribute.ts";
import { g } from "../../util/index.ts";

/** Options fournies par `getResult()` (teams[0] = equipe a domicile). */
export type Zengm2dResultOptions = {
	gid: number;
	day: number | undefined;
	teams: [any, any];
	homeCourtFactor: number;
	neutralSite: boolean;
	/**
	 * Match regarde en direct : le pont fournit alors aussi le play-by-play au
	 * format natif ZenGM (texte + canal `stat`), traduit depuis le moteur 2D.
	 * Le box score live resultant est identique au box score du moteur.
	 */
	doPlayByPlay?: boolean;
};

/**
 * Descripteur compact et serialisable (JSON, quelques Ko) permettant de
 * reconstruire le match a l'identique.
 *
 * Le moteur 2D est deterministe : plutot que de transferer une trajectoire de
 * plusieurs milliers de frames (dizaines de Mo), on transfere l'entree du
 * moteur et on la rejoue. `simHash` permet de verifier que le rejeu est bien le
 * meme match (meme version de moteur, meme graine, memes entrees, meme
 * politique). Le type est partage avec l'UI (`src/common`) : une seule
 * definition du contrat de rejeu.
 */
export type {
	Zengm2dPolicySelection,
	Zengm2dReplayDescriptor,
} from "../../../common/zengm2dReplay.basketball.ts";
/**
 * Decimation par defaut de la trajectoire pour le rendu : 1 frame toutes les 6
 * ticks, soit 10 images par seconde de temps de jeu (60 ticks/s de base).
 */
export const DEFAULT_TRAJECTORY_DECIMATION = 6;

const heightOf = (p: any): number => p?.heightInMeters ?? 2;

/** Convertit un joueur GameSim en ratings moteur (normalises 0..100). */
const playerToRatings = (p: any): number[] => {
	const cr = (name: string): number => {
		const value = p.compositeRating?.[name];
		return typeof value === "number" && Number.isFinite(value) ? value : 0.5;
	};
	// Les composite ratings GameSim sont des proportions (~0..1+) : on les ramene
	// a l'echelle 0..100 avec un centrage sur 0.5 (formule documentee, spec 12.2).
	const to100 = (v: number): number =>
		Math.min(100, Math.max(1, 50 + (v - 0.5) * 100));

	const hgt = Math.min(100, Math.max(1, ((heightOf(p) - 1.72) / 0.44) * 100));
	const stre = to100((cr("pace") + cr("athleticism")) / 2);
	const spd = to100(cr("pace"));
	const jmp = to100(cr("athleticism"));
	const endu = to100(cr("endurance"));
	const ins = to100(cr("shootingAtRim"));
	const dnk = to100((cr("shootingAtRim") + cr("athleticism")) / 2);
	const ft = to100(cr("shootingFT"));
	const fg = to100(
		(cr("shootingAtRim") + cr("shootingLowPost") + cr("shootingMidRange")) / 3,
	);
	const tp = to100(cr("shootingThreePointer"));
	const oiq = to100((cr("usage") + cr("passing")) / 2);
	const diq = to100(
		(cr("defense") + cr("defenseInterior") + cr("defensePerimeter")) / 3,
	);
	const drb = to100(cr("dribbling"));
	const pss = to100(cr("passing"));
	const reb = to100(cr("rebounding"));

	return [
		hgt,
		stre,
		spd,
		jmp,
		endu,
		ins,
		dnk,
		ft,
		fg,
		tp,
		oiq,
		diq,
		drb,
		pss,
		reb,
	];
};

export const teamToInput = (team: any): TeamInput => ({
	tid: team.id,
	abbrev: team.abbrev ?? String(team.id),
	name: team.region ? `${team.region} ${team.name ?? ""}`.trim() : undefined,
	players: (team.player ?? []).map((p: any): PlayerInput => {
		const input: PlayerInput = {
			pid: p.id,
			name: p.name,
			pos: p.pos,
			jerseyNumber: p.jerseyNumber,
			ratings: playerToRatings(p),
		};
		// Indisponible : le moteur ecarte les joueurs dont l'injury n'est pas
		// "playingThrough". Les joueurs qui jouent blesse ont deja un
		// compositeRating diminue par loadTeams : aucune penalite a repasser ici.
		if (p.injured) {
			input.injury = { gamesRemaining: 99 };
		}
		return input;
	}),
});

/**
 * Configuration du moteur deduite des regles de la ligue : une ligue 5x10 min,
 * 5 fautes eliminatories ou 12 joueurs sur le terrain doit se simuler pareil en
 * 2D et en natif. Ce que ZenGM ne modelise pas (rayon a 3 points, horloge de
 * tir, taille du terrain, echelle de temps) garde la valeur par defaut du NBA.
 */
export const sportConfigFromLeague = (): SportConfig => {
	const playoffs = g.get("phase") === PHASE.PLAYOFFS;
	const overtimeLength = playoffs
		? (g.get("overtimeLengthPlayoffs", "current") ??
			g.get("overtimeLength", "current"))
		: g.get("overtimeLength", "current");
	const rawMaxOvertimes = playoffs
		? g.get("maxOvertimesPlayoffs", "current")
		: g.get("maxOvertimes", "current");
	const foulsUntilBonus = g.get("foulsUntilBonus");
	// ZenGM autorise des prolongations illimitees (null) ; le moteur a besoin
	// d'une borne pour garantir la terminaison.
	const maxOvertimes =
		typeof rawMaxOvertimes === "number" && Number.isFinite(rawMaxOvertimes)
			? rawMaxOvertimes
			: 20;

	return {
		...NBA_CONFIG,
		name: "ZenGM",
		numPeriods: g.get("numPeriods"),
		periodSeconds: g.get("quarterLength") * 60,
		overtimeSeconds: overtimeLength * 60,
		maxOvertimes,
		foulOutLimit: g.get("foulsNeededToFoulOut"),
		teamFoulsForPenalty: foulsUntilBonus[0] ?? NBA_CONFIG.teamFoulsForPenalty,
		numPlayersOnCourt: g.get("numPlayersOnCourt"),
	};
};

/**
 * Frequence des blessures, alignee sur le reglage de la ligue. Le moteur est
 * calibre sur 0.00085 blessure par joueur et par minute : on garde cette valeur
 * au reglage par defaut de ZenGM et on ne fait varier que le ratio, afin qu'une
 * ligue sans blessures (ou avec un reglage personnalise) soit respectee.
 */
export const injuryPerPlayerMinuteFromLeague = (): number => {
	const defaultRate = unwrapGameAttribute(defaultGameAttributes, "injuryRate");
	const rate = g.get("injuryRate");
	const ratio = defaultRate > 0 ? rate / defaultRate : 1;
	return 0.00085 * Math.max(0, ratio);
};

/**
 * Repartit `total` entre des poids (methode du plus grand reste) : deterministe
 * et exact, la somme des valeurs rendues vaut toujours `total`.
 */
const allocate = (total: number, weights: number[]): number[] => {
	const safeTotal = Math.max(0, Math.round(total));
	const weightSum = weights.reduce((acc, w) => acc + Math.max(0, w), 0);
	if (safeTotal === 0 || weightSum <= 0) {
		return weights.map(() => 0);
	}

	const exact = weights.map((w) => (Math.max(0, w) * safeTotal) / weightSum);
	const out = exact.map(Math.floor);
	let remainder = safeTotal - out.reduce((acc, v) => acc + v, 0);

	const order = exact
		.map((v, i) => ({ index: i, fraction: v - Math.floor(v) }))
		.sort((a, b) => b.fraction - a.fraction || a.index - b.index);

	for (const entry of order) {
		if (remainder <= 0) {
			break;
		}
		out[entry.index] = (out[entry.index] ?? 0) + 1;
		remainder -= 1;
	}

	return out;
};

/** Colonnes ZenGM des tirs a 2 points, dans l'ordre d'allocation. */
const TWO_POINT_SPLITS = ["AtRim", "LowPost", "MidRange"] as const;

/** Index de split pour un shotType moteur (null = 3 points ou lancer franc). */
const twoPointSplitIndex = (shotType: string): number | null => {
	// putBack et tipIn sont des tirs pres du cercle.
	if (shotType === "atRim" || shotType === "putBack" || shotType === "tipIn") {
		return 0;
	}
	if (shotType === "lowPost") {
		return 1;
	}
	if (shotType === "midRange") {
		return 2;
	}
	return null;
};

type PlayerEventCounts = {
	made: number[];
	missed: number[];
	blocked: number;
};

/**
 * Compte, par joueur, les tirs a 2 points reussis/manques par zone et les tirs
 * contrés, a partir des evenements du moteur. Les MAKE/MISS de lancers francs
 * portent `shotType: "ft"` et sont ignores ici (ft/fta viennent du box score).
 */
const playerEventCounts = (
	result: MatchResult,
): Map<number, PlayerEventCounts> => {
	const byPid = new Map<number, PlayerEventCounts>();
	const countsFor = (pid: number): PlayerEventCounts => {
		let counts = byPid.get(pid);
		if (!counts) {
			counts = { made: [0, 0, 0], missed: [0, 0, 0], blocked: 0 };
			byPid.set(pid, counts);
		}
		return counts;
	};

	for (const event of result.events) {
		// Un contre est impute au tireur contré (targetId), comme la colonne "ba"
		// ("blocks against") du moteur natif.
		if (event.type === "BLOCK" && event.targetId !== undefined) {
			countsFor(event.targetId).blocked += 1;
			continue;
		}

		if (event.type !== "MAKE" && event.type !== "MISS") {
			continue;
		}
		const pid = event.playerId;
		if (pid === undefined) {
			continue;
		}
		const shotType = String((event.data as any)?.shotType ?? "");
		const index = twoPointSplitIndex(shotType);
		if (index === null) {
			continue;
		}
		const counts = countsFor(pid);
		const bucket = event.type === "MAKE" ? counts.made : counts.missed;
		bucket[index] = (bucket[index] ?? 0) + 1;
	}

	return byPid;
};

/** Clone une equipe de `loadTeams` pour ne pas toucher aux objets partages. */
const cloneTeamForGame = (input: any) => ({
	...input,
	stat: { ...input.stat },
	player: input.player.map((p: any) => ({ ...p, stat: { ...p.stat } })),
});

/**
 * Politique de decision du moteur pour ce match : choix du joueur (reglage
 * `zengm2dPolicy`). Le chargement des poids est paresseux et mis en cache ; un
 * echec retombe sur l'heuristique (mode degrade), ce que le descripteur de
 * rejeu consigne ensuite (`policySelection` derive de `result.policyId`).
 */
export const policyForGame = (): Promise<MatchPolicy> =>
	createPolicy(g.get("zengm2dPolicy"));

export type Zengm2dMatchSetup = {
	options: Zengm2dResultOptions;
	config: SportConfig;
	injuryPerPlayerMinute: number;
	policy: MatchPolicy;
	homeInput: TeamInput;
	awayInput: TeamInput;
	tacticsOption?: { home?: TeamTactics; away?: TeamTactics };
	matchOptions: MatchOptions;
};

/**
 * Prepare les entrees du moteur pour un match ZenGM : memes equipes, meme
 * graine, meme politique que le pont, plus les options de coaching en direct.
 * Partage par `zengm2dResult` (match simule d'un bloc) et la session live V2.
 */
export const prepareZengm2dMatch = async (
	options: Zengm2dResultOptions & {
		coaching?: CoachingCommand[];
		timeoutsPerTeam?: number;
	},
): Promise<Zengm2dMatchSetup> => {
	const [homeTeam, awayTeam] = options.teams;
	const config = sportConfigFromLeague();
	const injuryPerPlayerMinute = injuryPerPlayerMinuteFromLeague();
	const policy = await policyForGame();

	const homeInput = teamToInput(homeTeam);
	const awayInput = teamToInput(awayTeam);
	const homeTactics = (homeTeam as { tactics?: TeamTactics }).tactics;
	const awayTactics = (awayTeam as { tactics?: TeamTactics }).tactics;
	const tactics: { home?: TeamTactics; away?: TeamTactics } = {};
	if (homeTactics !== undefined) {
		tactics.home = homeTactics;
	}
	if (awayTactics !== undefined) {
		tactics.away = awayTactics;
	}
	const tacticsOption =
		tactics.home !== undefined || tactics.away !== undefined
			? tactics
			: undefined;

	// Avantage du terrain : forme appliquee a l'equipe a domicile. La graine
	// inclut le facteur, sinon les iterations de "forceWin" (homeCourtFactor qui
	// varie) rejoueraient exactement le meme match.
	if (options.homeCourtFactor !== 1) {
		const factor = Math.min(1.1, Math.max(0.9, options.homeCourtFactor));
		for (const player of homeInput.players) {
			player.formFactor = factor;
		}
	}

	const matchOptions: MatchOptions = {
		seed: `zengm2d:bridge:${options.gid}:${options.day ?? 0}:${homeTeam.id}:${awayTeam.id}:${options.homeCourtFactor}`,
		home: homeInput,
		away: awayInput,
		config,
		recordTrajectory: "none",
		injuryPerPlayerMinute,
		league: { gid: options.gid, day: options.day, phase: g.get("phase") },
		neutralSite: options.neutralSite,
		policy,
		...(tacticsOption ? { tactics: tacticsOption } : {}),
		...(options.coaching ? { coaching: options.coaching } : {}),
		...(options.timeoutsPerTeam !== undefined
			? { timeoutsPerTeam: options.timeoutsPerTeam }
			: {}),
	};

	return {
		options,
		config,
		injuryPerPlayerMinute,
		policy,
		homeInput,
		awayInput,
		tacticsOption,
		matchOptions,
	};
};

export type Zengm2dGameResultsInput = {
	options: Zengm2dResultOptions;
	config: SportConfig;
	injuryPerPlayerMinute: number;
	homeInput: TeamInput;
	awayInput: TeamInput;
	tacticsOption?: { home?: TeamTactics; away?: TeamTactics };
	result: MatchResult;
	coaching?: CoachingCommand[];
};

/**
 * Convertit un resultat moteur (complet ou partiel) en `GameResults` au format
 * du moteur natif. Le descripteur de rejeu porte les commandes de coaching
 * eventuelles pour que le rejeu reproduise le match vecu.
 */
export const gameResultsFromMatchResult = ({
	options,
	config,
	injuryPerPlayerMinute,
	homeInput,
	awayInput,
	tacticsOption,
	result,
	coaching,
}: Zengm2dGameResultsInput): GameResults => {
	const counts = playerEventCounts(result);
	const injuredPids = new Set(
		result.injuries
			.filter((injury) => injury.newThisGame)
			.map((injury) => injury.pid),
	);

	const teams = ([0, 1] as const).map((side) => {
		const boxTeam = result.boxScore.teams[side];
		const team = cloneTeamForGame(options.teams[side]);

		for (const boxPlayer of boxTeam.players) {
			const p = team.player.find(
				(candidate: any) => candidate.id === boxPlayer.pid,
			);
			if (!p) {
				continue;
			}
			const stat = p.stat;
			const playerCounts = counts.get(boxPlayer.pid) ?? {
				made: [0, 0, 0],
				missed: [0, 0, 0],
				blocked: 0,
			};

			// Totaux : le box score du moteur fait autorite.
			const made2 = boxPlayer.fg - boxPlayer.tp;
			const missed2 = boxPlayer.fga - boxPlayer.tpa - made2;
			const madeByZone = allocate(made2, playerCounts.made);
			const missedByZone = allocate(Math.max(0, missed2), playerCounts.missed);

			stat.gp = boxPlayer.min > 0 ? 1 : 0;
			stat.gs = boxPlayer.startedGame ? 1 : 0;
			stat.min = boxPlayer.min;
			stat.pts = boxPlayer.pts;
			stat.fg = boxPlayer.fg;
			stat.fga = boxPlayer.fga;
			stat.tp = boxPlayer.tp;
			stat.tpa = boxPlayer.tpa;
			stat.ft = boxPlayer.ft;
			stat.fta = boxPlayer.fta;
			stat.orb = boxPlayer.orb;
			stat.drb = boxPlayer.drb;
			stat.ast = boxPlayer.ast;
			stat.stl = boxPlayer.stl;
			stat.blk = boxPlayer.blk;
			stat.tov = boxPlayer.tov;
			stat.pf = boxPlayer.pf;
			stat.ba = playerCounts.blocked;
			// ZenGM nomme le +/- "pm" (GameSim) ; le moteur l'appelle plusMinus.
			stat.pm = boxPlayer.plusMinus;

			for (const [index, split] of TWO_POINT_SPLITS.entries()) {
				const made = madeByZone[index] ?? 0;
				stat[`fg${split}`] = made;
				stat[`fga${split}`] = made + (missedByZone[index] ?? 0);
			}

			// Blessure signalee pendant le match : `newInjury` est la cle lue par
			// writePlayerStats (duree et type restent decides par ZenGM).
			if (injuredPids.has(boxPlayer.pid)) {
				p.injured = true;
				p.newInjury = true;
			}
		}

		const stat = team.stat;
		stat.pts = boxTeam.pts;
		stat.min = team.player.reduce((acc: number, p: any) => acc + p.stat.min, 0);
		stat.fg = boxTeam.fg;
		stat.fga = boxTeam.fga;
		stat.tp = boxTeam.tp;
		stat.tpa = boxTeam.tpa;
		stat.ft = boxTeam.ft;
		stat.fta = boxTeam.fta;
		stat.orb = boxTeam.orb;
		stat.drb = boxTeam.drb;
		stat.ast = boxTeam.ast;
		stat.stl = boxTeam.stl;
		stat.blk = boxTeam.blk;
		stat.tov = boxTeam.tov;
		stat.pf = boxTeam.pf;
		stat.ba = team.player.reduce((acc: number, p: any) => acc + p.stat.ba, 0);

		// Les splits equipe sont la somme des joueurs, exactement comme
		// recordStat() du moteur natif (equipe = somme des joueurs, verifie).
		for (const split of TWO_POINT_SPLITS) {
			stat[`fg${split}`] = team.player.reduce(
				(acc: number, p: any) => acc + p.stat[`fg${split}`],
				0,
			);
			stat[`fga${split}`] = team.player.reduce(
				(acc: number, p: any) => acc + p.stat[`fga${split}`],
				0,
			);
		}

		// Points par periode : indispensable au box score (BoxScoreWrapper).
		const scoreByPeriod = result.boxScore.scoreByPeriod;
		stat.ptsQtrs =
			scoreByPeriod.length > 0
				? scoreByPeriod.map((period) => (side === 0 ? period[0] : period[1]))
				: [boxTeam.pts];

		return team;
	});

	return {
		gid: options.gid,
		day: options.day,
		overtimes: result.overtimes,
		numPlayersOnCourt: config.numPlayersOnCourt,
		neutralSite: options.neutralSite,
		// Le moteur 2D ne produit ni play-by-play ZenGM ni action "clutch" : les
		// matchs regardes en direct restent simules par le moteur natif (play.ts),
		// et ces champs restent vides comme pour un match natif sans fin serree.
		clutchPlays: [],
		playByPlay: options.doPlayByPlay
			? buildPlayByPlay(result, config)
			: undefined,
		// Descripteur de rejeu : le rendu 2D (et le rejeu d'un match archive) le
		// consomme pour reconstruire la trajectoire a l'identique, sans transferer
		// des milliers de frames.
		zengm2d: {
			engineVersion: result.engineVersion,
			modelVersion: result.modelVersion,
			policyId: result.policyId,
			// Le rejeu (UI, match archive) doit rejouer le meme match : on
			// consigne la politique REELLEMENT utilisee (un modele absent a pu
			// faire retomber sur l'heuristique).
			policySelection: selectionForPolicyId(result.policyId),
			seed: result.seed,
			simHash: result.simHash,
			config,
			injuryPerPlayerMinute,
			neutralSite: options.neutralSite,
			home: homeInput,
			away: awayInput,
			...(tacticsOption ? { tactics: tacticsOption } : {}),
			...(coaching && coaching.length > 0 ? { coaching } : {}),
		} satisfies Zengm2dReplayDescriptor,
		team: teams as GameResults["team"],
	} as GameResults;
};

/**
 * Simule le match avec le moteur 2D et renvoie un `GameResults` equivalent a
 * celui du moteur natif (meme forme, memes cles de statistiques).
 */
export const zengm2dResult = async (
	options: Zengm2dResultOptions,
): Promise<GameResults> => {
	const setup = await prepareZengm2dMatch(options);
	const simulation = new MatchSimulation(setup.matchOptions);
	const result = simulation.run();
	return gameResultsFromMatchResult({
		options,
		config: setup.config,
		injuryPerPlayerMinute: setup.injuryPerPlayerMinute,
		homeInput: setup.homeInput,
		awayInput: setup.awayInput,
		tacticsOption: setup.tacticsOption,
		result,
	});
};

/**
 * Rejoue un match a partir de son descripteur (rendu 2D, rejeu d'un match
 * archive, tests de non-regression). Le resultat est identique au match d'origine
 * tant que `engineVersion` correspond et que la meme `policy` est fournie (voir
 * `policySelection` dans le descripteur) : `simHash` permet de le verifier.
 */
export const simulateFromReplay = (
	replay: Zengm2dReplayDescriptor,
	options: {
		recordTrajectory?: "none" | "full" | number;
		policy?: MatchPolicy;
	} = {},
): MatchResult => {
	const simulation = new MatchSimulation({
		seed: replay.seed,
		home: replay.home,
		away: replay.away,
		config: replay.config,
		recordTrajectory: options.recordTrajectory ?? "none",
		injuryPerPlayerMinute: replay.injuryPerPlayerMinute,
		modelVersion: replay.modelVersion,
		neutralSite: replay.neutralSite,
		...(replay.tactics ? { tactics: replay.tactics } : {}),
		...(replay.coaching ? { coaching: replay.coaching } : {}),
		...(options.policy ? { policy: options.policy } : {}),
	});
	const result = simulation.run();

	if (result.engineVersion !== replay.engineVersion) {
		throw new UnreplayableMatchError(
			`Moteur ${result.engineVersion} different de ${replay.engineVersion} : match non rejouable`,
		);
	}

	return result;
};

export default zengm2dResult;
