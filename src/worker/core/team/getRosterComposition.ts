import {
	PHASE,
	RATINGS,
	TEAM_OVR_RANK_KEYS,
} from "../../../common/constants.ts";
import type {
	RosterComposition,
	RosterCompositionDepth,
	RosterCompositionPlayer,
} from "../../../common/types.ts";
import { idb } from "../../db/index.ts";
import { g, helpers } from "../../util/index.ts";
import player from "../player/index.ts";
import { getDepth } from "./ovr.ts";
import { getOvrsByRankKey, valuesToRanks } from "./ovrRanks.ts";

const getImpacts = (ovrsByTeam: Record<string, number>[]) => {
	const impactsByTeam = ovrsByTeam.map(() => ({}) as Record<string, number>);
	for (const key of TEAM_OVR_RANK_KEYS) {
		const mean =
			ovrsByTeam.reduce((sum, ovrs) => sum + ovrs[key]!, 0) / ovrsByTeam.length;
		for (const [i, ovrs] of ovrsByTeam.entries()) {
			impactsByTeam[i]![key] = ovrs[key]! - mean;
		}
	}
	return impactsByTeam;
};

// A high percentile of the size of all impacts, rather than the max, so one outlier doesn't make everything else look average
const getImpactScale = (impactsByTeam: Record<string, number>[]) => {
	const sizes = impactsByTeam
		.flatMap((impacts) => Object.values(impacts).map(Math.abs))
		.sort((a, b) => a - b);
	return sizes[Math.floor(0.95 * (sizes.length - 1))] ?? 0;
};

// Outside of basketball, bench players are not part of team ovr. Their impacts come from the guessed weights in ovrByPosFactory's getWeight, which are so small that they'd barely show up on the same scale as starters. So they get their own scale, which still keeps the bench impacts for different positions comparable to each other, and is set so a typical bench looks about half as strong as typical starters. That's similar to basketball, where bench players' weights in team ovr are about 45% of the starters' weights.
const BENCH_IMPORTANCE = 0.5;

// Even an outlier bench shouldn't look as strong as the best starters, since the bench is less important
const MAX_BENCH_STRENGTH = 0.7;

const getStrengthScales = (
	impactsByDepth: Record<RosterCompositionDepth, Record<string, number>[]>,
): Record<RosterCompositionDepth, { scale: number; max: number }> => {
	if (__SPORT === "basketball") {
		// Bench players are part of team ovr, so their impacts can be compared to starters directly
		const scale = getImpactScale([
			...impactsByDepth.starters,
			...impactsByDepth.bench,
		]);
		return {
			starters: { scale, max: 1 },
			bench: { scale, max: 1 },
		};
	}

	return {
		starters: { scale: getImpactScale(impactsByDepth.starters), max: 1 },
		bench: {
			scale: getImpactScale(impactsByDepth.bench) / BENCH_IMPORTANCE,
			max: MAX_BENCH_STRENGTH,
		},
	};
};

// Current season only, since it compares against the current rosters of all teams
export const getRosterComposition = async (
	tid: number,
): Promise<RosterComposition | undefined> => {
	const teams = (await idb.cache.teams.getAll()).filter((t) => !t.disabled);
	const teamIndex = teams.findIndex((t) => t.tid === tid);
	if (teamIndex < 0) {
		return;
	}

	const playersAll = await idb.cache.players.indexGetAll("playersByTid", [
		0,
		Infinity,
	]);
	const players = await player.formatAll(playersAll, {
		attrs: [
			"pid",
			"tid",
			"name",
			"age",
			"injury",
			"value",
			"contract",
			"draft",
		],
		ratings: [
			"ovr",
			"pot",
			"pos",
			"ovrs",
			"pots",
			...(__SPORT === "basketball" ? RATINGS : []),
		],
		stats: [],
		season: g.get("season"),
		showNoStats: true,
		showRookies: true,
		fuzz: true,
	});

	// Sorted by pid so ties in team.ovr are broken the same way as on the Power Rankings page
	players.sort((a, b) => a.pid - b.pid);
	const playersByTid = Map.groupBy(players, (p) => p.tid);

	const playoffs = g.get("phase") === PHASE.PLAYOFFS;
	const getOvrsByTeam = (depth: RosterCompositionDepth) =>
		teams.map((t) =>
			getOvrsByRankKey(playersByTid.get(t.tid) ?? [], { depth, playoffs }),
		);
	const ovrsByDepth = {
		starters: getOvrsByTeam("starters"),
		bench: getOvrsByTeam("bench"),
	};
	const getRank = (depth: RosterCompositionDepth, key: string) =>
		valuesToRanks(ovrsByDepth[depth].map((ovrs) => ovrs[key]!))[teamIndex]!;

	// Difference from the league average, for every team
	const impactsByDepth = {
		starters: getImpacts(ovrsByDepth.starters),
		bench: getImpacts(ovrsByDepth.bench),
	};
	const strengthScales = getStrengthScales(impactsByDepth);
	const getStrength = (depth: RosterCompositionDepth, key: string) => {
		const { scale, max } = strengthScales[depth];
		if (scale === 0) {
			return 0;
		}
		const strength = impactsByDepth[depth][teamIndex]![key]! / scale;
		return helpers.bound(strength, -max, max);
	};

	const teamPlayers = playersByTid.get(tid) ?? [];
	const byKey: RosterComposition["byKey"] = {};
	for (const key of TEAM_OVR_RANK_KEYS) {
		const depth = getDepth(teamPlayers, key);
		const depthPlayers = depth.players.map(
			({ p, value }): RosterCompositionPlayer => {
				// Keys are positions, outside of basketball
				const ovrs: Record<string, number> = p.ratings.ovrs;
				const pots: Record<string, number> = p.ratings.pots;
				return {
					pid: p.pid,
					name: p.name,
					age: p.age,
					pos: p.ratings.pos,
					injury: p.injury,
					ovr: __SPORT === "basketball" ? p.ratings.ovr : ovrs[key]!,
					pot: __SPORT === "basketball" ? p.ratings.pot : pots[key]!,
					value,
					contract: p.contract,
					draft: {
						year: p.draft.year,
					},
				};
			},
		);

		const getDepthInfo = (
			depth: RosterCompositionDepth,
			players: RosterCompositionPlayer[],
		) => ({
			rank: getRank(depth, key),
			strength: getStrength(depth, key),
			players,
		});
		byKey[key] = {
			starters: getDepthInfo(
				"starters",
				depthPlayers.slice(0, depth.numStarters),
			),
			bench: getDepthInfo("bench", depthPlayers.slice(depth.numStarters)),
		};
	}

	return {
		byKey,
	};
};
