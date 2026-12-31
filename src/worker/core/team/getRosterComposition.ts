import {
	PHASE,
	RATINGS,
	TEAM_OVR_RANK_KEYS,
} from "../../../common/constants.ts";
import type {
	RosterComposition,
	RosterCompositionPlayer,
} from "../../../common/types.ts";
import { idb } from "../../db/index.ts";
import { g, helpers } from "../../util/index.ts";
import player from "../player/index.ts";
import type { DepthGroup, KeyDepth } from "./depthGroups.ts";
import { getDepths } from "./ovr.ts";
import { getRankKeyWeight, valuesToRanks } from "./ovrRanks.ts";

// For each team, for each of TEAM_OVR_RANK_KEYS, a number for each depth group
type ValuesByTeam = Record<string, number[]>[];

// The part of team ovr from a group of players, before scaling
const getGroupValue = <P>(depth: KeyDepth<P>, group: DepthGroup) => {
	let value = 0;
	for (const { value: playerValue, weight } of depth.players.slice(
		group.start,
		group.end,
	)) {
		value += weight * playerValue;
	}
	return value;
};

// Difference from the league average of the same group, for every team
const getImpacts = (valuesByTeam: ValuesByTeam): ValuesByTeam => {
	const means: Record<string, number[]> = {};
	for (const key of TEAM_OVR_RANK_KEYS) {
		means[key] = valuesByTeam[0]![key]!.map(
			(value, i) =>
				valuesByTeam.reduce((sum, values) => sum + values[key]![i]!, 0) /
				valuesByTeam.length,
		);
	}

	return valuesByTeam.map((values) => {
		const impacts: Record<string, number[]> = {};
		for (const key of TEAM_OVR_RANK_KEYS) {
			impacts[key] = values[key]!.map((value, i) => value - means[key]![i]!);
		}
		return impacts;
	});
};

// A high percentile of the size of all impacts, rather than the max, so one outlier doesn't make everything else look average
const getImpactScale = (impacts: number[]) => {
	const sizes = impacts.map(Math.abs).sort((a, b) => a - b);
	return sizes[Math.floor(0.95 * (sizes.length - 1))] ?? 0;
};

// Outside of basketball, bench players mostly have small weights in team ovr, either the guessed weights in ovrByPosFactory's getWeight or (in hockey) the backup goalie's low weight. Those are so small that they'd barely show up on the same scale as the groups before the bench. So they get their own scale, which still keeps the bench impacts for different positions comparable to each other, and is set so a typical bench looks about half as strong as typical starters. That's similar to basketball, where bench players' weights in team ovr are about 45% of the starters' weights.
const BENCH_IMPORTANCE = 0.5;

// Even an outlier bench shouldn't look as strong as the best starters, since the bench is less important
const MAX_BENCH_STRENGTH = 0.7;

type StrengthScale = { scale: number; max: number };

// One scale for the bench and one for the groups before it, since different groups at the same position (like hockey lines) all have real weights in team ovr and so are comparable
const getStrengthScales = (
	impactsByTeam: ValuesByTeam,
	groupsByKey: Record<string, DepthGroup[]>,
): { bench: StrengthScale; other: StrengthScale } => {
	const benchImpacts = [];
	const otherImpacts = [];
	for (const impacts of impactsByTeam) {
		for (const [key, groupImpacts] of Object.entries(impacts)) {
			for (const [i, impact] of groupImpacts.entries()) {
				if (groupsByKey[key]![i]!.type === "bench") {
					benchImpacts.push(impact);
				} else {
					otherImpacts.push(impact);
				}
			}
		}
	}

	if (__SPORT === "basketball") {
		// Bench players are part of team ovr, so their impacts can be compared to starters directly
		const scale = getImpactScale([...otherImpacts, ...benchImpacts]);
		return {
			bench: { scale, max: 1 },
			other: { scale, max: 1 },
		};
	}

	return {
		bench: {
			scale: getImpactScale(benchImpacts) / BENCH_IMPORTANCE,
			max: MAX_BENCH_STRENGTH,
		},
		other: { scale: getImpactScale(otherImpacts), max: 1 },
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
	const depthsByTeam = teams.map((t) =>
		getDepths(playersByTid.get(t.tid) ?? [], { playoffs }),
	);
	const valuesByTeam: ValuesByTeam = depthsByTeam.map((depths) => {
		const values: Record<string, number[]> = {};
		for (const key of TEAM_OVR_RANK_KEYS) {
			const depth = depths[key]!;
			values[key] = depth.groups.map(
				(group) => getRankKeyWeight(key) * getGroupValue(depth, group),
			);
		}
		return values;
	});

	// Groups only differ between teams in how many players are on the bench
	const teamDepths = depthsByTeam[teamIndex]!;
	const groupsByKey: Record<string, DepthGroup[]> = {};
	for (const key of TEAM_OVR_RANK_KEYS) {
		groupsByKey[key] = teamDepths[key]!.groups;
	}

	const impactsByTeam = getImpacts(valuesByTeam);
	const strengthScales = getStrengthScales(impactsByTeam, groupsByKey);
	const getStrength = (key: string, i: number) => {
		const { scale, max } =
			groupsByKey[key]![i]!.type === "bench"
				? strengthScales.bench
				: strengthScales.other;
		if (scale === 0) {
			return 0;
		}
		const strength = impactsByTeam[teamIndex]![key]![i]! / scale;
		return helpers.bound(strength, -max, max);
	};

	const byKey: RosterComposition["byKey"] = {};
	for (const key of TEAM_OVR_RANK_KEYS) {
		const depth = teamDepths[key]!;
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

		byKey[key] = depth.groups.map((group, i) => ({
			type: group.type,
			number: group.number,
			rank: valuesToRanks(valuesByTeam.map((values) => values[key]![i]!))[
				teamIndex
			]!,
			strength: getStrength(key, i),
			players: depthPlayers.slice(group.start, group.end),
		}));
	}

	return {
		byKey,
	};
};
