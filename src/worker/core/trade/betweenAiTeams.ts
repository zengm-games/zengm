import { idb } from "../../db/index.ts";
import { g, local } from "../../util/index.ts";
import { team } from "../index.ts";
import { getContractSummaryOrThrow } from "../contract/index.ts";
import isUntradable from "./isUntradable.ts";
import makeItWork from "./makeItWork.ts";
import processTrade from "./processTrade.ts";
import summary from "./summary.ts";
import type { Player, TradeTeams } from "../../../common/types.ts";
import type { LayaTradeHint } from "../../../common/layaGm.ts";
import { choice } from "../../../common/random.ts";
import { ValueChangeCalculator } from "../team/ValueChangeCalculator.ts";
import type { RosterFitCalculator } from "../team/rosterFit.ts";
import { ROSTER_FIT_IN_TRADES } from "../../../common/constants.ts";

const getAITids = async () => {
	const teams = await idb.cache.teams.getAll();
	return teams
		.filter((t) => {
			if (t.disabled) {
				return false;
			}

			if (
				(local.autoPlayUntil || g.get("spectator")) &&
				!g.get("challengeNoTrades")
			) {
				return true;
			}
			return !g.get("userTids").includes(t.tid);
		})
		.map((t) => t.tid);
};

// The assets one team starts an attempt with, before makeItWork fills in the rest
type TradeStart = {
	tid: number;
	otherTid: number;
	pids: number[];
	dpids: number[];
};

// A random team offers a random player and/or draft pick to another random team
const getRandomTradeStart = async (
	aiTids: number[],
	gmHints?: Record<number, LayaTradeHint>,
): Promise<TradeStart | undefined> => {
	// Biais laya GM (reglage "laya") : privilegier les equipes dont la direction
	// veut bouger (tradeFocus != none, ou clear_space au-dessus de la taxe).
	const activeTids =
		gmHints === undefined
			? []
			: aiTids.filter((tid2) => {
					const hint = gmHints[tid2];
					return (
						hint !== undefined &&
						(hint.tradeFocus !== "none" || hint.capMove === "clear_space")
					);
				});
	const tid =
		activeTids.length > 0 && Math.random() < 0.6
			? choice(activeTids)
			: choice(aiTids);
	const otherTid = choice(aiTids.filter((tid2) => tid !== tid2));

	const players = (
		await idb.cache.players.indexGetAll("playersByTid", tid)
	).filter((p) => !isUntradable(p).untradable);
	const draftPicks = await idb.cache.draftPicks.indexGetAll(
		"draftPicksByTid",
		tid,
	);

	if (players.length === 0 && draftPicks.length === 0) {
		return;
	}

	const r = Math.random();
	const pids: number[] = [];
	const dpids: number[] = [];

	if ((r < 0.7 || draftPicks.length === 0) && players.length > 0) {
		// Weight by player value - good player more likely to be in trade
		const p = choice(players, (p) => p.value);
		if (!p) {
			return;
		}
		pids.push(p.pid);
	} else if ((r < 0.85 || players.length === 0) && draftPicks.length > 0) {
		dpids.push(choice(draftPicks).dpid);
	} else {
		// Weight by player value - good player more likely to be in trade
		const p = choice(players, (p) => p.value);
		const dp = choice(draftPicks);
		if (!p || !dp) {
			return;
		}
		pids.push(p.pid);
		dpids.push(dp.dpid);
	}

	return { tid, otherTid, pids, dpids };
};

// Some attempts start from a player who would help a typical team more than his own, like a good backup QB, and offer him to a team that needs him. Otherwise those players rarely move, because random attempts rarely pick them and a team that needs them. These attempts succeed about twice as often as random ones, so this also increases the number of trades.
const PROB_SURPLUS_ATTEMPT = 0.5;

// Could take on p's contract without sending any salary back, which the trade would probably need otherwise
const hasCapRoomFor = async (tid: number, p: Player) => {
	if (g.get("salaryCapType") === "none") {
		return true;
	}

	const payroll = await team.getPayroll(tid);
	return payroll + getContractSummaryOrThrow(p).amount <= g.get("salaryCap");
};

// The player is picked from every AI team, weighted towards the biggest differences between how much he would help a typical team and how much he helps his own team. The other team is weighted towards the teams he would help the most.
const getSurplusTradeStart = async (
	aiTids: number[],
	rosterFit: RosterFitCalculator,
): Promise<TradeStart | undefined> => {
	const candidates = [];
	for (const tid of aiTids) {
		const players = await idb.cache.players.indexGetAll("playersByTid", tid);
		for (const p of players) {
			if (isUntradable(p).untradable) {
				continue;
			}

			const surplus =
				(await rosterFit.getTypicalTeamOvrDiff(p)) -
				(await rosterFit.getTeamOvrDiff(p, tid));
			if (surplus > 0) {
				candidates.push({ p, surplus });
			}
		}
	}

	if (candidates.length === 0) {
		return;
	}

	const { p } = choice(candidates, ({ surplus }) => surplus ** 2);

	const otherTids = [];
	const diffs = [];
	for (const tid of aiTids) {
		if (tid !== p.tid && (await hasCapRoomFor(tid, p))) {
			otherTids.push(tid);
			diffs.push(await rosterFit.getTeamOvrDiff(p, tid));
		}
	}

	if (otherTids.length === 0) {
		return;
	}

	return {
		tid: p.tid,
		otherTid: choice(
			otherTids,
			diffs.map((diff) => diff ** 2),
		),
		pids: [p.pid],
		dpids: [],
	};
};

const attempt = async (
	valueChangeCalculator: ValueChangeCalculator,
	gmHints?: Record<number, LayaTradeHint>,
) => {
	const aiTids = await getAITids();

	if (aiTids.length < 2) {
		return false;
	}

	let start;
	if (ROSTER_FIT_IN_TRADES && Math.random() < PROB_SURPLUS_ATTEMPT) {
		start = await getSurplusTradeStart(aiTids, valueChangeCalculator.rosterFit);
	}
	start ??= await getRandomTradeStart(aiTids, gmHints);

	if (!start) {
		return false;
	}

	const { tid, otherTid, pids, dpids } = start;

	const teams0: TradeTeams = [
		{
			dpids,
			dpidsExcluded: [],
			pids,
			pidsExcluded: [],
			tid,
		},
		{
			dpids: [],
			dpidsExcluded: [],
			pids: [],
			pidsExcluded: [],
			tid: otherTid,
		},
	];

	const teams = await makeItWork(teams0, {
		holdUserConstant: false,
		maxAssetsToAdd: 5,
		valueChangeCalculator,
	});

	if (!teams) {
		return false;
	}

	// Don't do trades of just picks, it's weird usually
	if (teams[0].pids.length === 0 && teams[1].pids.length === 0) {
		return false;
	}

	// Don't do trades for nothing, it's weird usually
	if (teams[1].pids.length === 0 && teams[1].dpids.length === 0) {
		return false;
	}

	const tradeSummary = await summary(teams);

	if (tradeSummary.warning) {
		return false;
	}

	// Make sure this isn't a really shitty trade
	const dv2 = await valueChangeCalculator.evaluate({
		tid: teams[0].tid,
		pidsAdd: teams[1].pids,
		pidsRemove: teams[0].pids,
		dpidsAdd: teams[1].dpids,
		dpidsRemove: teams[0].dpids,
		tradingPartnerTid: undefined,
	});
	if (Math.abs(dv2) > 15) {
		return false;
	}

	const finalTids: [number, number] = [teams[0].tid, teams[1].tid];
	await processTrade(teams, undefined);

	return finalTids;
};

const DEFAULT_NUM_TEAMS = 30;

const betweenAiTeams = async (gmHints?: Record<number, LayaTradeHint>) => {
	if (g.get("forceHistoricalRosters")) {
		return false;
	}

	// If aiTradesFactor is not an integer, use the fractional part as a probability. Like for 3.5, 50% of the times it will be 3, and 50% will be 4.
	// Also scale so there are fewer trade attempts if there are fewer teams.
	let float = g.get("aiTradesFactor");
	if (__SPORT === "baseball") {
		float *= 0.25;
	}
	if (g.get("numActiveTeams") < DEFAULT_NUM_TEAMS) {
		float *= g.get("numActiveTeams") / DEFAULT_NUM_TEAMS;
	}
	let numAttempts = Math.floor(float);
	const remainder = float % 1;
	if (remainder > 0 && Math.random() < remainder) {
		numAttempts += 1;
	}

	if (numAttempts > 0) {
		// This runs every day when simulating games, so it needs to be fast
		const valueChangeCalculator = new ValueChangeCalculator({ quick: true });

		for (let i = 0; i < numAttempts; i++) {
			const tradeTids = await attempt(valueChangeCalculator, gmHints);
			if (tradeTids) {
				// Don't need to recompute draft pick value
				valueChangeCalculator.invalidateCache({ teams: tradeTids });
			}
		}
	}
};

export default betweenAiTeams;
