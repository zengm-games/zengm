/**
 * Session de match en direct avec coaching (V2, moteur zengm2d 1.24.0).
 *
 * Difference fondatrice avec le direct historique : le match n'est plus
 * pre-simule et enregistre avant la premiere image. Le worker garde une
 * simulation autoritative (`MatchSimulation`), la fait avancer par segments
 * (un par periode, pause de quart-temps) et n'ecrit le resultat officiel
 * qu'au coup de sifflet final. Pendant la lecture, le coach peut appeler un
 * temps-mort ou changer ses tactiques : la commande est posee sur la timeline
 * du match, le segment courant est re-simule depuis le snapshot de debut de
 * periode (deterministe, RNG/memoires/tactiques compris) et l'UI recoit le
 * nouveau delta de play-by-play a jouer.
 */
import { PHASE } from "../../../common/constants.ts";
import type { Conditions } from "../../../common/types.ts";
import type { TeamTactics } from "../../../common/tactics.ts";
import type {
	LiveApplyTacticsParam,
	LiveDeltaPayload,
	LiveNextSegmentParam,
	LiveSessionInfo,
	LiveStartPayload,
	LiveTimeoutParam,
} from "../../../common/liveCoaching.ts";
import type { CoachingCommand } from "../../../../zengm2d/engine/src/coaching.ts";
import {
	MatchSimulation,
	type MatchSnapshot,
} from "../../../../zengm2d/engine/src/simulation.ts";
import {
	PlayByPlayTranslator,
	type PlayByPlayTranslatorState,
} from "./zengm2dPlayByPlay.basketball.ts";
import {
	gameResultsFromMatchResult,
	prepareZengm2dMatch,
	type Zengm2dMatchSetup,
} from "./zengm2dBridge.basketball.ts";
import loadTeams from "./loadTeams.ts";
import writePlayerStats from "./writePlayerStats.ts";
import writeTeamStats from "./writeTeamStats.ts";
import writeGameStats, { gameSimToBoxScore } from "./writeGameStats.ts";
import updatePlayoffSeries from "./updatePlayoffSeries.ts";
import { setLiveSimRatingsStatsPopoverPlayers } from "./setLiveSimRatingsStatsPopoverPlayers.ts";
import { advStats } from "../../util/advStats.ts";
import {
	getOneUpcomingGame,
	recomputeLocalUITeamOvrs,
} from "../../util/recomputeLocalUITeamOvrs.ts";
import { boxScoreToLiveSim } from "../../views/liveGame.ts";
import { idb } from "../../db/index.ts";
import {
	g,
	local,
	lock,
	logEvent,
	toUI,
	updatePlayMenu,
	updateStatus,
} from "../../util/index.ts";
import { phase, season, team } from "../index.ts";
import type { GameResults } from "../../../common/types.ts";

type RawTacticsPair = { home?: TeamTactics; away?: TeamTactics };

type LiveSession = {
	gid: number;
	conditions: Conditions;
	setup: Zengm2dMatchSetup;
	teams: [any, any];
	sim: MatchSimulation;
	/** Etat au debut du segment courant (debut de la periode), avant re-simulation. */
	baseSnapshot: MatchSnapshot;
	/** Index du premier evenement moteur du segment courant dans `sim.log.events`. */
	baseEventIndex: number;
	/** Commandes ajoutees pendant le segment courant (temps-morts, tactiques). */
	segmentCommands: CoachingCommand[];
	/** Timeline complete du match (pour le rejeu/descripteur). */
	timeline: CoachingCommand[];
	/** Etat du traducteur play-by-play au debut du segment courant. */
	translatorBaseState: PlayByPlayTranslatorState;
	translator: PlayByPlayTranslator;
	/** Plays cumules avant le segment courant. */
	playsBeforeSegment: any[];
	/** Plays cumules du match jusqu'a la fin du segment simule. */
	cumulativePlays: any[];
	/** Index de fin du segment courant dans `sim.log.events`. */
	splitIndex: number;
	status: "quarter" | "finished";
	committed: boolean;
	confetti: boolean;
	simHash?: string;
	rawTactics: RawTacticsPair;
	userSide: 0 | 1;
	initialPayload?: LiveStartPayload;
};

const sessions = new Map<number, LiveSession>();

const cloneJson = <T>(value: T): T => structuredClone(value);

/** Index de fin d'un segment : juste apres le dernier PERIOD_END (ou la fin du match). */
const splitEventIndex = (sim: MatchSimulation): number => {
	const events = sim.log.events;
	if (sim.finished) {
		return events.length;
	}
	for (let i = events.length - 1; i >= 0; i--) {
		if (events[i]?.type === "PERIOD_END") {
			return i + 1;
		}
	}
	return events.length;
};

/**
 * Conditions pour qu'une partie regardee en direct passe par la session V2
 * (coaching + snapshot). Les cas non geres par le moteur 2D (Elam, All-Star,
 * god mode) gardent le direct historique.
 */
export const liveCoachingEligible = async (gid: number): Promise<boolean> => {
	if (g.get("zengm2d") === "off" || g.get("elam")) {
		return false;
	}
	const schedule = await season.getSchedule(true);
	const game = schedule.find((candidate) => candidate.gid === gid);
	if (!game) {
		return false;
	}
	if (game.homeTid < 0 || game.awayTid < 0) {
		return false;
	}
	if (game.forceWin !== undefined) {
		return false;
	}
	const mode = g.get("zengm2d");
	const userTids = g.get("userTids");
	const isUserGame =
		userTids.includes(game.homeTid) || userTids.includes(game.awayTid);
	if (mode !== "authoritative" && !isUserGame) {
		return false;
	}
	return true;
};

const buildInfo = (session: LiveSession): LiveSessionInfo => ({
	gid: session.gid,
	status: session.status,
	completedPeriod: session.sim.finished
		? session.sim.period
		: Math.max(0, session.sim.period - 1),
	nextPeriod: session.sim.period,
	tick: session.sim.tick,
	score: [session.sim.score[0], session.sim.score[1]],
	timeoutsLeft: [session.sim.timeoutsLeft[0], session.sim.timeoutsLeft[1]],
	userSide: session.userSide,
	tactics: cloneJson(session.rawTactics),
	totalPlays: session.cumulativePlays.length,
	confetti: session.confetti,
	...(session.simHash ? { simHash: session.simHash } : {}),
});

const deltaPayload = (
	session: LiveSession,
	consumedPlays: number,
): LiveDeltaPayload => ({
	ok: true,
	events: session.cumulativePlays.slice(Math.max(0, consumedPlays)),
	info: buildInfo(session),
	coaching: cloneJson(session.timeline),
});

const computeConfetti = async (results: GameResults): Promise<boolean> => {
	if (g.get("phase") < PHASE.PLAYOFFS) {
		return false;
	}
	const { gameStats } = await gameSimToBoxScore(results, 0);
	if (!gameStats.playoffs || gameStats.numGamesToWinSeries === undefined) {
		return false;
	}
	const playoffSeries = await idb.cache.playoffSeries.get(g.get("season"));
	if (!playoffSeries) {
		return false;
	}
	const finalRound = playoffSeries.series.at(-1);
	if (finalRound?.length !== 1) {
		return false;
	}
	const finalMatchup = finalRound[0]!;
	const [tid0, tid1] = [results.team[0].id, results.team[1].id] as const;
	const isFinals =
		(finalMatchup.home.tid === tid0 && finalMatchup.away?.tid === tid1) ||
		(finalMatchup.home.tid === tid1 && finalMatchup.away?.tid === tid0);
	if (!isFinals) {
		return false;
	}
	const maxWon = Math.max(finalMatchup.home.won, finalMatchup.away?.won ?? 0);
	return maxWon >= gameStats.numGamesToWinSeries;
};

/**
 * Ecrit le resultat officiel du match en direct (box score, stats, classement,
 * blessures, calendrier, phase) — meme effectif que `cbSaveResults` pour un
 * match unique, mais seulement au coup de sifflet final.
 */
const commitLiveGame = async (session: LiveSession) => {
	const { setup, teams, gid, conditions } = session;
	const finalResult = session.sim.resultSoFar();
	session.simHash = finalResult.simHash;

	const results = gameResultsFromMatchResult({
		options: setup.options,
		config: setup.config,
		injuryPerPlayerMinute: setup.injuryPerPlayerMinute,
		homeInput: setup.homeInput,
		awayInput: setup.awayInput,
		tacticsOption: setup.tacticsOption,
		result: finalResult,
		coaching: session.timeline,
	});
	session.confetti = await computeConfetti(results);

	await setLiveSimRatingsStatsPopoverPlayers([results]);

	const { injuryTexts, stopPlay } = await writePlayerStats(
		[results],
		conditions,
	);
	const att = await writeTeamStats(results);
	const gameToUi = await writeGameStats(results, att, conditions);

	await idb.cache.schedule.delete(gid);

	if (g.get("phase") === PHASE.PLAYOFFS) {
		await updatePlayoffSeries([results] as any, conditions);
	} else {
		const schedule = await season.getSchedule();
		if (schedule.length > 0) {
			await team.updateClinchedPlayoffs(false, conditions);
		}
	}

	if (injuryTexts.length > 0) {
		logEvent(
			{
				type: "injuredList",
				text: injuryTexts.join("<br>"),
				showNotification: true,
				persistent: stopPlay,
				saveToDb: false,
			},
			conditions,
		);
	}

	local.minFractionDiffs = undefined;

	if (gameToUi) {
		const gamesToUi = [gameToUi];
		const upcomingGame = await getOneUpcomingGame();
		if (upcomingGame) {
			gamesToUi.push(upcomingGame);
		}
		await toUI("mergeGames", [gamesToUi], conditions);
	} else {
		await recomputeLocalUITeamOvrs();
	}

	await advStats();

	const playoffsOver =
		g.get("phase") === PHASE.PLAYOFFS &&
		(await season.newSchedulePlayoffsDay());

	await updateStatus("Saving...");
	await idb.cache.flush();
	await updateStatus("Idle");
	await lock.set("gameSim", false);

	const remainingSchedule = await season.getSchedule();
	if (g.get("phase") < PHASE.PLAYOFFS) {
		if (remainingSchedule.length === 0) {
			await phase.newPhase(PHASE.PLAYOFFS, conditions, true);
		}
	} else if (playoffsOver) {
		await phase.newPhase(PHASE.DRAFT_LOTTERY, conditions, true);
	}
	await updatePlayMenu();
	void teams;
};

const finalizeIfFinished = async (session: LiveSession) => {
	if (!session.sim.finished) {
		return;
	}
	session.status = "finished";
	if (session.committed) {
		return;
	}
	session.committed = true;
	await commitLiveGame(session);
};

/** Re-simule le segment courant depuis le snapshot de debut de periode. */
const resimulateCurrentSegment = async (session: LiveSession) => {
	const sim = MatchSimulation.restore(
		session.setup.matchOptions,
		session.baseSnapshot,
	);
	for (const command of session.segmentCommands) {
		sim.addCoachingCommand(command);
	}
	sim.runToPeriodEnd();
	const endIndex = splitEventIndex(sim);
	const translator = PlayByPlayTranslator.fromSnapshot(
		session.setup.config,
		session.translatorBaseState,
	);
	const partial = sim.resultSoFar();
	// Le premier segment est traduit avec `init` (equipes/joueurs + titulaires) :
	// le snapshot du traducteur pris avant la traduction initiale est vide, donc
	// une re-simulation du 1er quart-temps doit refaire le meme `init`, sinon
	// tous les evenements `stat` disparaissent du delta (box score live fige,
	// index `consumedPlays` decale) — reproduit par un temps-mort en Q1.
	const segPlays = translator.translate(
		sim.log.events.slice(session.baseEventIndex, endIndex),
		partial.boxScore,
		{ init: session.baseEventIndex === 0, reconcile: true },
	);
	session.sim = sim;
	session.translator = translator;
	session.cumulativePlays = session.playsBeforeSegment.concat(segPlays);
	session.splitIndex = endIndex;
	session.status = sim.finished ? "finished" : "quarter";
	await finalizeIfFinished(session);
};

/**
 * Demarre une session live : simule le premier quart-temps, construit la box
 * score initiale (records d'avant-match) et renvoie le premier delta.
 */
export const liveStart = async (
	gid: number,
	conditions: Conditions,
): Promise<LiveStartPayload> => {
	const existing = sessions.get(gid);
	if (existing?.initialPayload) {
		return existing.initialPayload;
	}

	if (!lock.canStartGames()) {
		throw new Error("Une simulation est deja en cours.");
	}

	try {
		await updateStatus("Playing...");
		const schedule = await season.getSchedule(true);
		const game = schedule.find((candidate) => candidate.gid === gid);
		if (!game) {
			throw new Error("Match introuvable dans le calendrier.");
		}

		const userError = await team.checkRosterSizes("user");
		if (userError) {
			throw new Error(userError);
		}

		const loaded = await loadTeams([game.homeTid, game.awayTid], conditions);
		const homeTeam = loaded[game.homeTid];
		const awayTeam = loaded[game.awayTid];
		if (!homeTeam || !awayTeam) {
			throw new Error("Equipes du match introuvables.");
		}

		const neutralSite =
			g.get("phase") === PHASE.PLAYOFFS &&
			(g.get("neutralSite") === "playoffs" ||
				(g.get("neutralSite") === "finals" && Boolean(game.finals)));

		const setup = await prepareZengm2dMatch({
			gid,
			day: game.day,
			teams: [homeTeam, awayTeam],
			homeCourtFactor: 1,
			neutralSite,
		});

		const sim = new MatchSimulation(setup.matchOptions);
		const baseSnapshot = sim.snapshot();
		sim.runToPeriodEnd();
		const splitIndex = splitEventIndex(sim);

		const translator = new PlayByPlayTranslator(setup.config);
		const translatorBaseState = translator.snapshot();
		const partial = sim.resultSoFar();
		const firstPlays = translator.translate(
			sim.log.events.slice(0, splitIndex),
			partial.boxScore,
			{ init: true, reconcile: true },
		);

		// Box score initiale : on construit la Game comme le ferait le moteur
		// natif, mais sans ecrire quoi que ce soit (silencieux, aucun log).
		const previewResults = gameResultsFromMatchResult({
			options: setup.options,
			config: setup.config,
			injuryPerPlayerMinute: setup.injuryPerPlayerMinute,
			homeInput: setup.homeInput,
			awayInput: setup.awayInput,
			tacticsOption: setup.tacticsOption,
			result: partial,
		});
		const { gameStats } = await gameSimToBoxScore(previewResults, 0);
		const payload = await boxScoreToLiveSim({
			allStars: undefined,
			boxScore: gameStats,
			confetti: false,
			playByPlay: firstPlays,
			zengm2d: previewResults.zengm2d,
		});

		const rawTactics: RawTacticsPair = {};
		if (homeTeam.tactics !== undefined) {
			rawTactics.home = cloneJson(homeTeam.tactics);
		}
		if (awayTeam.tactics !== undefined) {
			rawTactics.away = cloneJson(awayTeam.tactics);
		}

		const userTids = g.get("userTids");
		const userSide: 0 | 1 = userTids.includes(homeTeam.id)
			? 0
			: userTids.includes(awayTeam.id)
				? 1
				: 0;

		const session: LiveSession = {
			gid,
			conditions,
			setup,
			teams: [homeTeam, awayTeam],
			sim,
			baseSnapshot,
			baseEventIndex: 0,
			segmentCommands: [],
			timeline: [],
			translatorBaseState,
			translator,
			playsBeforeSegment: [],
			cumulativePlays: firstPlays,
			splitIndex,
			status: sim.finished ? "finished" : "quarter",
			committed: false,
			confetti: false,
			rawTactics,
			userSide,
		};
		sessions.set(gid, session);
		await setLiveSimRatingsStatsPopoverPlayers([previewResults]);
		await finalizeIfFinished(session);

		const info = buildInfo(session);
		const startPayload: LiveStartPayload = {
			initialBoxScore: payload.initialBoxScore,
			events: payload.events,
			zengm2d: payload.zengm2d,
			confetti: payload.confetti,
			otl: payload.otl,
			quarterLength: payload.quarterLength,
			coaching: cloneJson(session.timeline),
			info,
		};
		session.initialPayload = startPayload;

		if (session.sim.finished) {
			await lock.set("gameSim", false);
		}
		return startPayload;
	} catch (error) {
		sessions.delete(gid);
		await lock.set("gameSim", false);
		await updateStatus("Idle");
		throw error;
	}
};

/**
 * Passe la pause de quart-temps : applique d'eventuelles tactiques au
 * boundary courant et simule le quart-temps suivant.
 */
export const liveNextSegment = async (
	param: LiveNextSegmentParam,
	_conditions?: Conditions,
): Promise<LiveDeltaPayload> => {
	const session = sessions.get(param.gid);
	if (!session) {
		throw new Error("Aucune session live pour ce match.");
	}
	if (session.sim.finished) {
		return deltaPayload(session, param.consumedPlays);
	}

	const applyAtBoundary = (side: 0 | 1, tactics: TeamTactics) => {
		const raw = cloneJson(tactics);
		session.sim.setTeamTactics(side, raw);
		const command: CoachingCommand = {
			tick: session.sim.tick,
			kind: "tactics",
			team: side,
			tactics: raw,
		};
		session.timeline.push(command);
		session.rawTactics[side === 0 ? "home" : "away"] = raw;
	};
	if (param.tactics?.home !== undefined) {
		applyAtBoundary(0, param.tactics.home);
	}
	if (param.tactics?.away !== undefined) {
		applyAtBoundary(1, param.tactics.away);
	}

	// Nouveau segment : l'etat courant (tactiques appliquees) est la base de
	// re-simulation en cas de temps-mort pendant ce quart-temps.
	session.baseSnapshot = session.sim.snapshot();
	session.baseEventIndex = session.splitIndex;
	session.segmentCommands = [];
	session.playsBeforeSegment = session.cumulativePlays.slice();
	session.translatorBaseState = session.translator.snapshot();

	session.sim.runToPeriodEnd();
	const endIndex = splitEventIndex(session.sim);
	const partial = session.sim.resultSoFar();
	const segPlays = session.translator.translate(
		session.sim.log.events.slice(session.baseEventIndex, endIndex),
		partial.boxScore,
		{ reconcile: true },
	);
	session.cumulativePlays = session.playsBeforeSegment.concat(segPlays);
	session.splitIndex = endIndex;
	session.status = session.sim.finished ? "finished" : "quarter";
	await finalizeIfFinished(session);

	return deltaPayload(session, param.consumedPlays);
};

/** Temps-mort demande par le coach pendant la lecture du segment courant. */
/**
 * Termine le match pour une sauvegarde « plus tard » : simule les quart-temps
 * restants avec la timeline de coaching courante, ecrit le resultat officiel
 * (comme un match termine) et renvoie le play-by-play complet + le descripteur
 * de rejeu final. L'UI stocke ce payload : la reprise rejoue tout le match
 * (y compris les commandes de coaching) depuis le point courant.
 */
export const liveFinishForSave = (
	gid: number,
): Promise<{ events: any[]; zengm2d: any; confetti: boolean }> => {
	const session = sessions.get(gid);
	if (!session) {
		throw new Error("Aucune session live pour ce match.");
	}
	return liveFinishForSaveInner(session);
};

const liveFinishForSaveInner = async (
	session: LiveSession,
): Promise<{ events: any[]; zengm2d: any; confetti: boolean }> => {
	let guard = 0;
	while (!session.sim.finished && guard++ < 40) {
		session.baseSnapshot = session.sim.snapshot();
		session.baseEventIndex = session.splitIndex;
		session.segmentCommands = [];
		session.playsBeforeSegment = session.cumulativePlays.slice();
		session.translatorBaseState = session.translator.snapshot();
		session.sim.runToPeriodEnd();
		const endIndex = splitEventIndex(session.sim);
		const partial = session.sim.resultSoFar();
		const segPlays = session.translator.translate(
			session.sim.log.events.slice(session.baseEventIndex, endIndex),
			partial.boxScore,
			{ reconcile: true },
		);
		session.cumulativePlays = session.playsBeforeSegment.concat(segPlays);
		session.splitIndex = endIndex;
		session.status = session.sim.finished ? "finished" : "quarter";
	}
	if (!session.sim.finished) {
		throw new Error("Impossible de terminer le match pour la sauvegarde.");
	}
	await finalizeIfFinished(session);
	const finalResult = session.sim.resultSoFar();
	session.simHash = finalResult.simHash;
	const finalResults = gameResultsFromMatchResult({
		options: session.setup.options,
		config: session.setup.config,
		injuryPerPlayerMinute: session.setup.injuryPerPlayerMinute,
		homeInput: session.setup.homeInput,
		awayInput: session.setup.awayInput,
		tacticsOption: session.setup.tacticsOption,
		result: finalResult,
		coaching: session.timeline,
	});
	const payload = {
		events: session.cumulativePlays.slice(),
		zengm2d: finalResults.zengm2d,
		confetti: session.confetti,
	};
	sessions.delete(session.gid);
	return payload;
};

export const liveCallTimeout = async (
	param: LiveTimeoutParam,
	_conditions?: Conditions,
): Promise<LiveDeltaPayload> => {
	const session = sessions.get(param.gid);
	if (!session) {
		throw new Error("Aucune session live pour ce match.");
	}
	if (session.sim.finished) {
		return deltaPayload(session, param.consumedPlays);
	}
	if (session.sim.timeoutsLeft[param.team] > 0) {
		const baseTick = session.baseSnapshot.tick;
		const tick = Math.min(
			session.sim.tick,
			Math.max(baseTick, Math.floor(param.tick)),
		);
		const command: CoachingCommand = {
			tick,
			kind: "timeout",
			team: param.team,
		};
		session.segmentCommands.push(command);
		session.timeline.push(command);
		await resimulateCurrentSegment(session);
	}
	return deltaPayload(session, param.consumedPlays);
};

/** Changement de tactiques pendant une pause (temps-mort). */
export const liveApplyTactics = async (
	param: LiveApplyTacticsParam,
	_conditions?: Conditions,
): Promise<LiveDeltaPayload> => {
	const session = sessions.get(param.gid);
	if (!session) {
		throw new Error("Aucune session live pour ce match.");
	}
	if (session.sim.finished) {
		return deltaPayload(session, param.consumedPlays);
	}
	const raw = cloneJson(param.tactics);
	const baseTick = session.baseSnapshot.tick;
	const tick = Math.min(
		session.sim.tick,
		Math.max(baseTick, Math.floor(param.tick)),
	);
	const command: CoachingCommand = {
		tick,
		kind: "tactics",
		team: param.team,
		tactics: raw,
	};
	session.segmentCommands.push(command);
	session.timeline.push(command);
	session.rawTactics[param.team === 0 ? "home" : "away"] = raw;
	await resimulateCurrentSegment(session);
	return deltaPayload(session, param.consumedPlays);
};

/** Abandonne un direct non termine : le match reste au calendrier, rien n'est ecrit. */
export const liveAbort = async (gid: number): Promise<void> => {
	const session = sessions.get(gid);
	sessions.delete(gid);
	if (!session) {
		return;
	}
	if (!session.committed) {
		local.liveSimRatingsStatsPopoverPlayers = undefined;
		await updateStatus("Idle");
		await lock.set("gameSim", false);
		await updatePlayMenu();
	}
};

export const clearLiveSessions = () => {
	sessions.clear();
};
