import { PHASE } from "../../common/constants.ts";
import { draft, game, season, trade } from "../core/index.ts";
import {
	liveAbort,
	liveApplyTactics,
	liveCallTimeout,
	liveCoachingEligible,
	liveNextSegment,
	liveFinishForSave,
	liveStart,
} from "../core/game/liveSession.ts";
import { idb } from "../db/index.ts";
import { g, helpers, logEvent, toUI, updateStatus } from "../util/index.ts";
import type { Conditions, TradeTeams } from "../../common/types.ts";
import type {
	LiveApplyTacticsParam,
	LiveNextSegmentParam,
	LiveTimeoutParam,
} from "../../common/liveCoaching.ts";

type TradeForOptions = {
	dpid?: number;
	pid?: number;
	otherDpids?: number[];
	otherPids?: number[];
	tid?: number;
	userDpids?: number[];
	userPids?: number[];
};

const tradeFor = async (arg: TradeForOptions, conditions: Conditions) => {
	let teams: TradeTeams | undefined;

	if (arg.pid !== undefined) {
		const p = await idb.cache.players.get(arg.pid);

		if (!p || p.tid < 0) {
			return;
		}

		// Start new trade for a single player, like a Trade For button
		teams = [
			{
				tid: g.get("userTid"),
				pids: [],
				pidsExcluded: [],
				dpids: [],
				dpidsExcluded: [],
			},
			{
				tid: p.tid,
				pids: [arg.pid],
				pidsExcluded: [],
				dpids: [],
				dpidsExcluded: [],
			},
		];
	} else if (arg.dpid !== undefined) {
		const dp = await idb.cache.draftPicks.get(arg.dpid);

		if (!dp) {
			return;
		}

		// Start new trade for a single player, like a Trade For button
		teams = [
			{
				tid: g.get("userTid"),
				pids: [],
				pidsExcluded: [],
				dpids: [],
				dpidsExcluded: [],
			},
			{
				tid: dp.tid,
				pids: [],
				pidsExcluded: [],
				dpids: [arg.dpid],
				dpidsExcluded: [],
			},
		];
	} else if (
		arg.userPids &&
		arg.userDpids &&
		arg.otherPids &&
		arg.otherDpids &&
		arg.tid !== undefined
	) {
		// Start a new trade with everything specified, from the trading block
		teams = [
			{
				tid: g.get("userTid"),
				pids: arg.userPids,
				pidsExcluded: [],
				dpids: arg.userDpids,
				dpidsExcluded: [],
			},
			{
				tid: arg.tid,
				pids: arg.otherPids,
				pidsExcluded: [],
				dpids: arg.otherDpids,
				dpidsExcluded: [],
			},
		];
	} else if (arg.tid !== undefined) {
		// Start trade with team, like from League Finances
		teams = [
			{
				tid: g.get("userTid"),
				pids: [],
				pidsExcluded: [],
				dpids: [],
				dpidsExcluded: [],
			},
			{
				tid: arg.tid,
				pids: [],
				pidsExcluded: [],
				dpids: [],
				dpidsExcluded: [],
			},
		];
	}

	// Start a new trade based on a list of pids and dpids, like from the trading block
	if (teams) {
		await trade.create(teams);
		toUI("realtimeUpdate", [[], helpers.leagueUrl(["trade"])], conditions);
	}
};

export const runDraft = async (
	action: Parameters<typeof draft.runPicks>[0],
	conditions: Conditions,
) => {
	if (
		g.get("phase") === PHASE.DRAFT ||
		g.get("phase") === PHASE.FANTASY_DRAFT ||
		g.get("phase") === PHASE.EXPANSION_DRAFT
	) {
		await updateStatus("Draft in progress...");
		await draft.runPicks(action, conditions);
		const draftPicks = await draft.getOrder();

		if (draftPicks.length === 0) {
			await updateStatus("Idle");
		}
	}
};

const untilPick = async (dpid: number, conditions: Conditions) => {
	await runDraft({ type: "untilPick", dpid }, conditions);
};

const addToTradingBlock = (
	// Require at least one of pids or dpids
	param:
		| {
				pids: number[];
				dpids?: number[];
		  }
		| {
				pids?: number[];
				dpids: number[];
		  },
	conditions: Conditions,
) => {
	toUI(
		"realtimeUpdate",
		[[], helpers.leagueUrl(["trading_block"]), param],
		conditions,
	);
};

const liveGame = async (gid: number, conditions: Conditions) => {
	// Session V2 (coaching en direct + snapshot) quand le moteur 2D est actif et
	// que le match est eligible ; sinon direct historique pre-simule.
	if (await liveCoachingEligible(gid)) {
		let payload;
		try {
			payload = await liveStart(gid, conditions);
		} catch (error) {
			logEvent(
				{
					type: "error",
					text: `Direct indisponible : ${(error as Error).message}`,
					showNotification: true,
					saveToDb: false,
				},
				conditions,
			);
			return;
		}
		await toUI(
			"realtimeUpdate",
			[
				[],
				helpers.leagueUrl(["live_game"]),
				{
					fromAction: true,
					gidOneGame: gid,
					playByPlay: payload.events,
					zengm2d: payload.zengm2d,
					liveV2: {
						initialBoxScore: payload.initialBoxScore,
						confetti: payload.confetti,
						otl: payload.otl,
						quarterLength: payload.quarterLength,
						coaching: payload.coaching,
						info: payload.info,
					},
				},
			],
			conditions,
		);
		return;
	}

	await toUI(
		"realtimeUpdate",
		[
			[],
			helpers.leagueUrl(["live_game"]),
			{
				fromAction: true,
			},
		],
		conditions,
	);
	game.play(1, conditions, true, gid, true);
};

const liveNext = (param: LiveNextSegmentParam, conditions: Conditions) =>
	liveNextSegment(param, conditions);

const liveTimeout = (param: LiveTimeoutParam, conditions: Conditions) =>
	liveCallTimeout(param, conditions);

const liveTactics = (param: LiveApplyTacticsParam, conditions: Conditions) =>
	liveApplyTactics(param, conditions);

const liveAbandon = ({ gid }: { gid: number }) => liveAbort(gid);

const liveFinishSave = ({ gid }: { gid: number }) => liveFinishForSave(gid);

const simGame = async (gid: number, conditions: Conditions) => {
	await game.play(1, conditions, true, gid);
};

const simToGame = async (gid: number, conditions: Conditions) => {
	const numDays = await season.getDaysLeftSchedule(gid);
	await updateStatus("Playing..."); // For quick UI updating, before game.play
	await game.play(numDays, conditions);
};

export default {
	addToTradingBlock,
	liveAbandon,
	liveFinishSave,
	liveGame,
	liveNext,
	liveTactics,
	liveTimeout,
	simGame,
	simToGame,
	tradeFor,
	untilPick,
};
