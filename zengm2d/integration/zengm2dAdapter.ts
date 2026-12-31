/**
 * Adaptateur d'integration ZenGM (spec sections 9.4 et 12).
 *
 * Principe : l'adaptateur ne modifie jamais le coeur de ZenGM. Il
 * 1. lit une sauvegarde de ligue (formes structurelles, aucun import du coeur) ;
 * 2. produit les entrees du moteur via `leagueToMatchInputs` ;
 * 3. convertit le resultat du moteur en objet compatible `GameResults`, celui
 *    que consomme `src/worker/core/game/writeGameStats.ts:gameSimToBoxScore` ;
 * 4. calcule les deltas de statistiques de saison que le worker appliquera via
 *    ses propres fonctions d'ecriture (`writePlayerStats`, `writeTeamStats`).
 *
 * Aucune ecriture directe en base : les points d'accroche sont documentes dans
 * `integration/README.md`.
 */
import { leagueToMatchInputs, validateLeagueState, type AdapterLeagueLike } from "../engine/src/adapter.ts";
import { CorruptedLeagueStateError, InsufficientRosterError } from "../engine/src/errors.ts";
import { MatchSimulation } from "../engine/src/simulation.ts";
import { NBA_CONFIG, type SportConfig } from "../engine/src/sportConfig.ts";
import type { MatchEvent } from "../engine/src/events.ts";
import type { MatchResult, PlayerStats, TeamInput, TrajectoryFrame } from "../engine/src/types.ts";

export type ZenGmPlayerLike = {
	pid: number;
	tid: number;
	name?: string;
	firstName?: string;
	lastName?: string;
	pos?: string;
	ratings?: number[];
	jerseyNumber?: number;
	injury?: { gamesRemaining?: number; type?: string; playingThrough?: boolean };
};

export type ZenGmTeamLike = {
	tid: number;
	abbrev?: string;
	region?: string;
	name?: string;
	players?: ZenGmPlayerLike[];
};

export type ZenGmLeagueLike = AdapterLeagueLike & {
	lid?: number;
	season?: number;
	phase?: number;
	teams?: ZenGmTeamLike[];
	players?: ZenGmPlayerLike[];
};

export type SimulateLeagueMatchOptions = {
	homeTid: number;
	awayTid: number;
	gid?: number;
	day?: number;
	seed?: string;
	config?: SportConfig;
	policy?: unknown;
	recordTrajectory?: "none" | "full" | number;
	modelVersion?: string;
};

export type ZenGmPlayerStat = PlayerStats & {
	gp: number;
	gs: number;
	"+"?: number;
	"-"?: number;
	"+/−"?: number;
	fgAtRim: number;
	fgaAtRim: number;
	fgLowPost: number;
	fgaLowPost: number;
	fgMidRange: number;
	fgaMidRange: number;
};

export type ZenGmGameResults = {
	gid: number;
	day: number;
	overtimes: number;
	numPlayersOnCourt: number;
	scoringSummary: Array<{ period: number; team: number; clock: number; text: string; points: number }>;
	team: Array<{
		id: number;
		ovr: number;
		won: number;
		lost: number;
		tied: number;
		otl: number;
		stat: Record<string, number>;
		player: Array<{
			id: number;
			name: string;
			pos: string;
			jerseyNumber: number;
			stat: ZenGmPlayerStat;
			injury: { type: string; gamesRemaining: number; newThisGame?: boolean };
		}>;
	}>;
};

export type SeasonStatDelta = {
	teams: Array<{ tid: number; won: number; lost: number; pts: number; ptsAgainst: number; overtimes: number }>;
	players: Array<{
		pid: number;
		tid: number;
		gp: number;
		gs: number;
		min: number;
		pts: number;
		reb: number;
		ast: number;
		stl: number;
		blk: number;
		tov: number;
		pf: number;
		fg: number;
		fga: number;
		tp: number;
		tpa: number;
		ft: number;
		fta: number;
		plusMinus: number;
		injuryGamesRemaining: number;
		injuryNewThisGame: boolean;
	}>;
};

const ZENGM_POSITIONS = ["PG", "SG", "SF", "PF", "C", "G", "F", "FC", "GF"];

const normalizePos = (pos: string | undefined): string => {
	if (pos && ZENGM_POSITIONS.includes(pos)) {
		return pos;
	}
	return "F";
};

/** Verifie qu'une ligue peut etre simulee, avec des messages exploitables. */
export const inspectLeague = (league: ZenGmLeagueLike): { ok: boolean; problems: string[] } => {
	const problems: string[] = [];
	try {
		validateLeagueState(league);
	} catch (error) {
		problems.push((error as Error).message);
	}
	for (const team of league.teams ?? []) {
		const roster = (league.players ?? []).filter((player) => player.tid === team.tid);
		const available = roster.filter((player) => !player.injury || (player.injury.gamesRemaining ?? 0) <= 0);
		if (available.length < 5) {
			problems.push(`equipe ${team.abbrev ?? team.tid} : ${available.length} joueur(s) disponible(s) sur ${roster.length}`);
		}
		if (roster.length === 0) {
			problems.push(`equipe ${team.abbrev ?? team.tid} : aucun joueur`);
		}
	}
	return { ok: problems.length === 0, problems };
};

/** Simule un match de ligue avec le moteur 2D. */
export const simulateLeagueMatch = (
	league: ZenGmLeagueLike,
	options: SimulateLeagueMatchOptions,
): { result: MatchResult; home: TeamInput; away: TeamInput } => {
	const { home, away } = leagueToMatchInputs(league, options.homeTid, options.awayTid);
	const seed =
		options.seed ??
		`zengm2d:${league.lid ?? 0}:${league.season ?? 0}:${options.gid ?? 0}:${options.homeTid}:${options.awayTid}`;
	const simulation = new MatchSimulation({
		seed,
		home,
		away,
		config: options.config ?? NBA_CONFIG,
		policy: options.policy as never,
		recordTrajectory: options.recordTrajectory ?? "none",
		modelVersion: options.modelVersion ?? "none",
		league: { lid: league.lid, season: league.season, gid: options.gid, day: options.day, phase: league.phase },
	});
	const result = simulation.run();
	return { result, home, away };
};

/** Convertit le resultat du moteur en objet compatible `GameResults` (ZenGM). */
export const toGameResults = (
	result: MatchResult,
	options: { gid: number; day: number; rosterByTid: Record<number, string[]> },
): ZenGmGameResults => {
	const zoneStats = (events: MatchEvent[], pid: number) => {
		const stats = { fgAtRim: 0, fgaAtRim: 0, fgLowPost: 0, fgaLowPost: 0, fgMidRange: 0, fgaMidRange: 0 };
		for (const event of events) {
			if (event.playerId !== pid) {
				continue;
			}
			const shotType = event.data?.shotType;
			if (event.type === "SHOT") {
				if (shotType === "atRim") {
					stats.fgaAtRim++;
				} else if (shotType === "lowPost") {
					stats.fgaLowPost++;
				} else if (shotType === "midRange") {
					stats.fgaMidRange++;
				}
			} else if (event.type === "MAKE") {
				if (shotType === "atRim") {
					stats.fgAtRim++;
				} else if (shotType === "lowPost") {
					stats.fgLowPost++;
				} else if (shotType === "midRange") {
					stats.fgMidRange++;
				}
			}
		}
		return stats;
	};

	const team = result.boxScore.teams.map((boxTeam) => {
		const players = boxTeam.players.map((player) => {
			const zones = zoneStats(result.events, player.pid);
			const stat: ZenGmPlayerStat = {
				gp: player.min > 0 ? 1 : 0,
				gs: player.startedGame ? 1 : 0,
				min: player.min,
				pts: player.pts,
				fg: player.fg,
				fga: player.fga,
				tp: player.tp,
				tpa: player.tpa,
				ft: player.ft,
				fta: player.fta,
				orb: player.orb,
				drb: player.drb,
				ast: player.ast,
				stl: player.stl,
				blk: player.blk,
				tov: player.tov,
				pf: player.pf,
				plusMinus: player.plusMinus,
				...zones,
			};
			return {
				id: player.pid,
				name: player.name,
				pos: normalizePos(player.pos),
				jerseyNumber: player.jerseyNumber,
				stat,
				injury: {
					type: player.injured ? "Blessure" : "Healthy",
					gamesRemaining: player.injuryGamesRemaining,
					newThisGame: result.injuries.some((injury) => injury.pid === player.pid && injury.newThisGame),
				},
			};
		});
		const teamStat: Record<string, number> = {
			pts: boxTeam.pts,
			fg: boxTeam.fg,
			fga: boxTeam.fga,
			tp: boxTeam.tp,
			tpa: boxTeam.tpa,
			ft: boxTeam.ft,
			fta: boxTeam.fta,
			orb: boxTeam.orb,
			drb: boxTeam.drb,
			ast: boxTeam.ast,
			stl: boxTeam.stl,
			blk: boxTeam.blk,
			tov: boxTeam.tov,
			pf: boxTeam.pf,
			poss: Object.values({}).length === 0 ? 0 : 0,
			pace: Math.round(result.advancedStats.teams[boxTeam.tid === result.boxScore.teams[0].tid ? 0 : 1].pace * 10) / 10,
		};
		const roster = options.rosterByTid[boxTeam.tid] ?? [];
		return {
			id: boxTeam.tid,
			ovr: roster.length > 0 ? Math.round(roster.length * 7) : 60,
			won: 0,
			lost: 0,
			tied: 0,
			otl: 0,
			stat: teamStat,
			player: players,
		};
	});

	return {
		gid: options.gid,
		day: options.day,
		overtimes: result.overtimes,
		numPlayersOnCourt: 5,
		scoringSummary: buildScoringSummary(result),
		team,
	};
};

/** Resume de marque par periode, exploitable par l'ecran de recap ZenGM. */
export const buildScoringSummary = (
	result: MatchResult,
): Array<{ period: number; team: number; clock: number; text: string; points: number }> => {
	const summary: Array<{ period: number; team: number; clock: number; text: string; points: number }> = [];
	for (const event of result.events) {
		if (event.type !== "MAKE") {
			continue;
		}
		const points = (event.data?.value as number) ?? 0;
		summary.push({
			period: event.period,
			team: event.team ?? 0,
			clock: Math.round(event.clock),
			points,
			text:
				event.data?.shotType === "ft"
					? "Lancer franc reussi"
					: `${points} points (${String(event.data?.shotType ?? "tir")})` + (event.data?.assistedBy ? " — passe decisive" : ""),
		});
	}
	return summary;
};

/** Deltas de statistiques de saison a appliquer par le worker ZenGM. */
export const buildSeasonStatDeltas = (result: MatchResult): SeasonStatDelta => {
	const winner = result.score[0] === result.score[1] ? null : result.score[0] > result.score[1] ? 0 : 1;
	const teams = result.boxScore.teams.map((team, index) => ({
		tid: team.tid,
		won: winner === index ? 1 : 0,
		lost: winner === null || winner !== index ? 1 : 0,
		pts: team.pts,
		ptsAgainst: result.boxScore.teams[index === 0 ? 1 : 0].pts,
		overtimes: result.overtimes,
	}));
	const players = result.boxScore.teams.flatMap((team) =>
		team.players.map((player) => ({
			pid: player.pid,
			tid: team.tid,
			gp: player.min > 0 ? 1 : 0,
			gs: player.startedGame ? 1 : 0,
			min: player.min,
			pts: player.pts,
			reb: player.orb + player.drb,
			ast: player.ast,
			stl: player.stl,
			blk: player.blk,
			tov: player.tov,
			pf: player.pf,
			fg: player.fg,
			fga: player.fga,
			tp: player.tp,
			tpa: player.tpa,
			ft: player.ft,
			fta: player.fta,
			plusMinus: player.plusMinus,
			injuryGamesRemaining: player.injuryGamesRemaining,
			injuryNewThisGame: result.injuries.some((injury) => injury.pid === player.pid && injury.newThisGame),
		})),
	);
	return { teams, players };
};

/** Applique les deltas a une copie superficielle de ligue (facilite les tests). */
export const applySeasonStatDeltas = (
	league: ZenGmLeagueLike,
	deltas: SeasonStatDelta,
): { teams: Array<Record<string, unknown>>; players: Array<Record<string, unknown>> } => {
	const teams = (league.teams ?? []).map((team) => {
		const delta = deltas.teams.find((candidate) => candidate.tid === team.tid);
		if (!delta) {
			return { ...team };
		}
		const record = (team as unknown as { record?: { won: number; lost: number } }).record ?? { won: 0, lost: 0 };
		return {
			...team,
			record: { won: record.won + delta.won, lost: record.lost + delta.lost },
		};
	});
	const players = (league.players ?? []).map((player) => {
		const delta = deltas.players.find((candidate) => candidate.pid === player.pid);
		if (!delta) {
			return { ...player };
		}
		const seasonStats = (player as unknown as { seasonStats?: Record<string, number> }).seasonStats ?? {};
		return {
			...player,
			seasonStats: {
				...seasonStats,
				gp: (seasonStats.gp ?? 0) + delta.gp,
				gs: (seasonStats.gs ?? 0) + delta.gs,
				min: Math.round(((seasonStats.min ?? 0) + delta.min) * 10) / 10,
				pts: (seasonStats.pts ?? 0) + delta.pts,
				reb: (seasonStats.reb ?? 0) + delta.reb,
				ast: (seasonStats.ast ?? 0) + delta.ast,
				stl: (seasonStats.stl ?? 0) + delta.stl,
				blk: (seasonStats.blk ?? 0) + delta.blk,
				tov: (seasonStats.tov ?? 0) + delta.tov,
				pf: (seasonStats.pf ?? 0) + delta.pf,
				fg: (seasonStats.fg ?? 0) + delta.fg,
				fga: (seasonStats.fga ?? 0) + delta.fga,
				tp: (seasonStats.tp ?? 0) + delta.tp,
				tpa: (seasonStats.tpa ?? 0) + delta.tpa,
				ft: (seasonStats.ft ?? 0) + delta.ft,
				fta: (seasonStats.fta ?? 0) + delta.fta,
				plusMinus: (seasonStats.plusMinus ?? 0) + delta.plusMinus,
			},
			injury:
				delta.injuryGamesRemaining > 0
					? { gamesRemaining: delta.injuryGamesRemaining, type: "Blessure" }
					: player.injury && !delta.injuryNewThisGame
						? { gamesRemaining: Math.max(0, (player.injury.gamesRemaining ?? 0) - 1) }
						: undefined,
		};
	});
	return { teams, players };
};

export const trajectoryFor = (result: MatchResult): TrajectoryFrame[] | undefined => result.trajectory;

export { CorruptedLeagueStateError, InsufficientRosterError };
