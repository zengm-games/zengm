import { POSITION_COUNTS } from "../../../common/constants.ts";
import {
	type DepthGroupConfig,
	getDepthGroups,
	getNumBeforeBench,
	type KeyDepth,
} from "./depthGroups.ts";

type Player = {
	value: number;
	ratings: {
		ovr: number;
		ovrs?: Record<string, number> | undefined;
		pos: string;
	};
};

export type PreparedRoster = {
	// How much ovr with depth "all" and useValue goes up when p joins the roster, after the excluded players leave, like the ones a team gives up in a trade. Excluded players must be on the roster.
	getDiff: (p: Player, excluded?: Player[]) => number;
};

// By position, the value of a player a team could get at any time, like from free agency. In the draft, where picks are scarce, a slot filled by a worse player, or by nobody, is worth no more than this. Not in free agency, where the players available are the replacements.
export type ReplacementValues = Record<string, number>;

export type PositionGroupPlayer<P> = {
	p: P;
	value: number;
};

// Players counted at each position, sorted by value
export type GetPositionGroups = <P extends Player>(
	players: P[],
	options: {
		getNumStarters: (pos: string) => number;
		getValue: (p: P, pos: string) => number;
	},
) => Map<string, PositionGroupPlayer<P>[]>;

export type PreparedPositionGroups<P> = {
	groups: Map<string, PositionGroupPlayer<P>[]>;

	// The groups after p joins the roster. Groups that didn't change are the same arrays as in groups.
	getGroupsWithPlayer: (p: P) => Map<string, PositionGroupPlayer<P>[]>;
};

export type PreparePositionGroups = <P extends Player>(
	players: P[],
	options: {
		getValue: (p: P, pos: string) => number;
	},
) => PreparedPositionGroups<P>;

// Every player at their natural position
const getNaturalPositionGroups: GetPositionGroups = (players, { getValue }) => {
	const playerInfo = players.map((p) => ({
		p,
		pos: p.ratings.pos,
		value: getValue(p, p.ratings.pos),
	}));
	playerInfo.sort((a, b) => b.value - a.value);
	return Map.groupBy(playerInfo, (info) => info.pos);
};

// A player's ovr at a position, or their value adjusted for how well they play that position
const getValue = (p: Player, pos: string, useValue: boolean | undefined) => {
	const posOvr = p.ratings.ovrs?.[pos] ?? p.ratings.ovr;
	if (!useValue) {
		return posOvr;
	}

	if (pos !== p.ratings.pos) {
		// value reflects the player's natural position, so adjust it for how well they play this one. Otherwise a good pitcher playing catcher counts as a good catcher.
		return p.value + posOvr - p.ratings.ovr;
	}

	return p.value;
};

const ovrByPosFactory = (
	weightsByPos: Record<string, number[]>,
	intercept: number,
	scale: (predictedMOV: number) => number,
	{
		depthGroupsByPos = {},
		positionGroups,
	}: {
		// How roster composition splits players at a position before the bench. Defaults to the players in weightsByPos as starters.
		depthGroupsByPos?: Record<string, DepthGroupConfig[]>;
		// For sports where a player can count at positions other than their natural one. counted is for team ovr, where each player should count once. display is for roster composition, which can show a player at several positions. prepareCounted gives the same groups as counted, but it's faster for adding many different players to the same roster.
		positionGroups?: {
			counted: GetPositionGroups;
			display: GetPositionGroups;
			prepareCounted: PreparePositionGroups;
		};
	} = {},
) => {
	const getDepthGroupConfigs = (pos: string) =>
		depthGroupsByPos[pos] ?? [
			{ type: "starters", numPlayers: weightsByPos[pos]!.length },
		];

	// Players before the bench, in roster composition
	const getNumStarters = (pos: string) =>
		getNumBeforeBench(getDepthGroupConfigs(pos));

	const getGroups = <P extends Player>(
		players: P[],
		useValue: boolean | undefined,
		kind: "counted" | "display" = "counted",
	) =>
		(positionGroups?.[kind] ?? getNaturalPositionGroups)(players, {
			getNumStarters,
			getValue: (p, pos) => getValue(p, pos, useValue),
		});

	const getWeight = (pos: string, i: number) => {
		const weights = weightsByPos[pos]!;
		let weight = weights[i];
		if (weight === undefined) {
			const minLength = weights.length;
			// Decay slower at positions with more injury substitutions.
			const base = (3 + minLength) * 0.05;
			const lastWeight = weights.at(-1)!;
			let exponent = i - minLength + 1;
			if (i >= POSITION_COUNTS[pos]!) {
				exponent += 2;
			}
			weight = lastWeight * base ** exponent;
		}
		return weight;
	};

	// Adds the weighted values at a position to predictedMOV. depth undefined means normal team ovr, which counts the players in weightsByPos.
	const addTerms = (
		predictedMOV: number,
		pos: string,
		values: number[],
		depth: "all" | undefined,
		coefficients?: number[],
	) => {
		const minLength = weightsByPos[pos]!.length;
		const end =
			depth === "all" ? Math.max(values.length, minLength) : minLength;
		for (let i = 0; i < end; i++) {
			// Prepared batches reuse coefficients, including extrapolated bench
			// weights. Both evaluators use the same coefficient and padding rules.
			const weight = coefficients
				? (coefficients[i] ??= getWeight(pos, i))
				: getWeight(pos, i);
			predictedMOV += weight * (values[i] ?? 0);
		}
		return predictedMOV;
	};

	const ovr = (
		players: Player[],
		{
			depth,
			onlyPos,
			useValue,
		}: { depth?: "all"; onlyPos?: string; useValue?: boolean },
	) => {
		let predictedMOV = intercept;
		for (const [pos, group] of getGroups(players, useValue)) {
			if (onlyPos !== undefined && onlyPos !== pos) {
				continue;
			}
			const values = group.map((info) => info.value);
			predictedMOV = addTerms(predictedMOV, pos, values, depth);
		}

		// The scale was fit for normal team ovr rated by ovr, so it doesn't apply to other subsets of players or value
		return onlyPos || depth !== undefined || useValue
			? predictedMOV
			: scale(predictedMOV);
	};

	// For roster composition, every position's players split into groups, starting with the ones that count in normal team ovr
	const getDepths = <P extends Player>(players: P[]) => {
		const groupsByPos = getGroups(players, false, "display");
		const depths: Record<string, KeyDepth<P>> = {};
		for (const pos of Object.keys(weightsByPos)) {
			const group = groupsByPos.get(pos) ?? [];
			depths[pos] = {
				groups: getDepthGroups(getDepthGroupConfigs(pos), group.length),
				players: group.map(({ p, value }, i) => ({
					p,
					value,
					weight: getWeight(pos, i),
				})),
			};
		}
		return depths;
	};

	// Replacement level at each position is a player well past the league's starters there, among players on teams and free agents, so a slot that would otherwise be empty counts as a cheap backup or free agent, rather than nobody. With N starters league-wide, that's the player at index 2N. At positions with fewer players, like K where teams carry only one, it's at index (N + number of players) / 2, halfway between the first non-starter and the end of the list, so it doesn't drop to the worst one. The index moves smoothly with the number of players, interpolating between neighbors, so replacement level never jumps when a few players come or go.
	const getReplacementValues = (
		players: Player[],
		numTeams: number,
	): ReplacementValues => {
		const playersByPos = Map.groupBy(players, (p) => p.ratings.pos);
		const replacementValues: ReplacementValues = {};
		for (const [pos, weights] of Object.entries(weightsByPos)) {
			const values = (playersByPos.get(pos) ?? [])
				.map((p) => p.value)
				.sort((a, b) => b - a);
			if (values.length === 0) {
				replacementValues[pos] = 0;
				continue;
			}

			const numStarters = numTeams * weights.length;
			const index = Math.min(
				2 * numStarters,
				(numStarters + values.length) / 2,
				values.length - 1,
			);
			const lower = Math.floor(index);
			const upper = Math.min(lower + 1, values.length - 1);
			replacementValues[pos] =
				values[lower]! + (index - lower) * (values[upper]! - values[lower]!);
		}
		return replacementValues;
	};

	type PreparedValues = {
		values: number[];
		getDiff: (value: number) => number;
	};

	// For quickly evaluating how adding each of many values to the same position changes its terms with depth "all". values must be sorted, highest first.
	const prepareValues = (
		pos: string,
		values: number[],
		replacementValue: number,
	): PreparedValues => {
		const getTerm = (value: number, i: number) =>
			weights[i]! * Math.max(value - replacementValue, 0);

		// One more than the number of values, to have room for the new one
		const weights = Array.from({ length: values.length + 1 }, (_, i) =>
			getWeight(pos, i),
		);

		// sums[i] is the sum of the first i terms, which don't change when a value is added after them
		const sums = [0];
		for (const [i, value] of values.entries()) {
			sums.push(sums[i]! + getTerm(value, i));
		}
		const sumBefore = sums.at(-1)!;

		return {
			values,
			getDiff: (value) => {
				let index = 0;
				while (index < values.length && values[index]! >= value) {
					index += 1;
				}

				// Everybody after the new value moves down a spot
				let sum = sums[index]! + getTerm(value, index);
				for (let i = index; i < values.length; i++) {
					sum += getTerm(values[i]!, i + 1);
				}
				return sum - sumBefore;
			},
		};
	};

	// For quickly evaluating how adding players to a roster changes ovr with depth "all" and useValue, like for comparing draft prospects, free agents, or players in a trade. With replacementValues, each player counts only for his value over replacement, so a team doesn't value filling a slot it could fill from free agency at any time. A preparation belongs to one roster at a point in time.
	const prepareWholeRoster = (
		players: Player[],
		replacementValues?: ReplacementValues,
	): PreparedRoster => {
		const coefficientsByPos: Record<string, number[]> = {};
		const sumWholeRosterTerms = (pos: string, values: number[]) => {
			const replacementValue = replacementValues?.[pos] ?? 0;
			return addTerms(
				0,
				pos,
				values.map((value) => Math.max(value - replacementValue, 0)),
				"all",
				(coefficientsByPos[pos] ??= []),
			);
		};

		if (positionGroups) {
			// A new player can change the groups at any position, but usually most are the same
			const { groups, getGroupsWithPlayer } = positionGroups.prepareCounted(
				players,
				{ getValue: (p, pos) => getValue(p, pos, true) },
			);

			const sumGroup = (pos: string, group: PositionGroupPlayer<Player>[]) =>
				sumWholeRosterTerms(
					pos,
					group.map((info) => info.value),
				);

			const sumsByGroup = new Map<PositionGroupPlayer<Player>[], number>();
			for (const [pos, group] of groups) {
				sumsByGroup.set(group, sumGroup(pos, group));
			}

			const evaluate = (groups: Map<string, PositionGroupPlayer<Player>[]>) => {
				let predictedMOV = intercept;
				for (const [pos, group] of groups) {
					predictedMOV += sumsByGroup.get(group) ?? sumGroup(pos, group);
				}
				return predictedMOV;
			};

			const baseline = evaluate(groups);

			return {
				getDiff: (p, excluded = []) => {
					if (excluded.length === 0) {
						return evaluate(getGroupsWithPlayer(p)) - baseline;
					}

					const roster = players.filter((p2) => !excluded.includes(p2));
					return prepareWholeRoster(roster, replacementValues).getDiff(p);
				},
			};
		}

		// Every player counts at his own position only, so adding a player only changes the terms at his position
		const groupsByPos = getGroups(players, true);
		const preparedByPos = new Map<string, PreparedValues>();
		const getPrepared = (pos: string) => {
			let prepared = preparedByPos.get(pos);
			if (!prepared) {
				prepared = prepareValues(
					pos,
					groupsByPos.get(pos)?.map((info) => info.value) ?? [],
					replacementValues?.[pos] ?? 0,
				);
				preparedByPos.set(pos, prepared);
			}
			return prepared;
		};

		return {
			getDiff: (p, excluded = []) => {
				const pos = p.ratings.pos;
				const prepared = getPrepared(pos);

				const excludedHere = excluded.filter((p2) => p2.ratings.pos === pos);
				if (excludedHere.length === 0) {
					return prepared.getDiff(p.value);
				}

				const values = prepared.values.slice();
				for (const p2 of excludedHere) {
					const index = values.indexOf(p2.value);
					if (index < 0) {
						throw new Error("Excluded player is not on the roster");
					}
					values.splice(index, 1);
				}
				return prepareValues(
					pos,
					values,
					replacementValues?.[pos] ?? 0,
				).getDiff(p.value);
			},
		};
	};

	return { getDepths, getReplacementValues, ovr, prepareWholeRoster };
};

export default ovrByPosFactory;
