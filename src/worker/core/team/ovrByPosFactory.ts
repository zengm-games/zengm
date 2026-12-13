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

type Group = { pos: string; values: number[]; terms: number[] };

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

const addTerms = (predictedMOV: number, terms: number[]) => {
	for (const term of terms) {
		predictedMOV += term;
	}
	return predictedMOV;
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
		// For sports where a player can count at positions other than their natural one. counted is for team ovr, where each player should count once. display is for roster composition, which can show a player at several positions.
		positionGroups?: {
			counted: GetPositionGroups;
			display: GetPositionGroups;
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

	// depth undefined means normal team ovr, which counts the players in weightsByPos
	const getTerms = (
		pos: string,
		values: number[],
		depth: "all" | undefined,
		coefficients?: number[],
	) => {
		const minLength = weightsByPos[pos]!.length;
		const end =
			depth === "all" ? Math.max(values.length, minLength) : minLength;
		const terms = [];
		for (let i = 0; i < end; i++) {
			// Prepared batches reuse coefficients, including extrapolated bench
			// weights. Both evaluators use the same coefficient and padding rules.
			const weight = coefficients
				? (coefficients[i] ??= getWeight(pos, i))
				: getWeight(pos, i);
			terms.push(weight * (values[i] ?? 0));
		}
		return terms;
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
			predictedMOV = addTerms(predictedMOV, getTerms(pos, values, depth));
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

	// Same as ovr with depth "all" and useValue. A preparation belongs to one roster at a point in time. Then you can more efficiently evaluate how adding one player to the team changes ovr, for a set of candidate players (such as draft prospects or free agents). Overall this is just like 2% faster for simming an entire season in FBGM, so not a huge improvement given the complexity, but maybe worth it.
	const prepareWholeRoster = (players: Player[]) => {
		const coefficientsByPos: Record<string, number[]> = {};
		const getWholeRosterTerms = (pos: string, values: number[]) =>
			getTerms(pos, values, "all", (coefficientsByPos[pos] ??= []));

		if (positionGroups) {
			// A new player can change the groups at every position, so evaluate the whole roster again
			const evaluate = (roster: Player[]) => {
				let predictedMOV = intercept;
				for (const [pos, group] of getGroups(roster, true)) {
					const values = group.map((info) => info.value);
					predictedMOV = addTerms(
						predictedMOV,
						getWholeRosterTerms(pos, values),
					);
				}
				return predictedMOV;
			};

			return {
				baseline: evaluate(players),
				withPlayer: (p: Player) => evaluate([...players, p]),
			};
		}

		const groups: Group[] = Array.from(
			getGroups(players, true),
			([pos, group]) => {
				const values = group.map((info) => info.value);
				return {
					pos,
					values,
					terms: getWholeRosterTerms(pos, values),
				};
			},
		);
		const groupsByPos = new Map(groups.map((group) => [group.pos, group]));
		let baseline = intercept;
		for (const group of groups) {
			baseline = addTerms(baseline, group.terms);
		}

		return {
			baseline,
			withPlayer: (p: Player) => {
				const group = groupsByPos.get(p.ratings.pos);
				const values = group?.values.slice() ?? [];
				let valueIndex = 0;
				while (valueIndex < values.length && values[valueIndex]! >= p.value) {
					valueIndex += 1;
				}
				values.splice(valueIndex, 0, p.value);
				const terms = getWholeRosterTerms(p.ratings.pos, values);

				// A new best player can also move their position group earlier in
				// the sum. Keep every individual addition in the ordinary order.
				let groupIndex;
				if (group !== undefined && valueIndex > 0) {
					groupIndex = groups.indexOf(group);
				} else {
					groupIndex = 0;
					while (
						groupIndex < groups.length &&
						groups[groupIndex]!.values[0]! >= p.value
					) {
						groupIndex += 1;
					}
				}

				let predictedMOV = intercept;
				for (let i = 0; i <= groups.length; i++) {
					if (i === groupIndex) {
						predictedMOV = addTerms(predictedMOV, terms);
					}
					const otherGroup = groups[i];
					if (otherGroup !== undefined && otherGroup !== group) {
						predictedMOV = addTerms(predictedMOV, otherGroup.terms);
					}
				}
				return predictedMOV;
			},
		};
	};

	return { getDepths, ovr, prepareWholeRoster };
};

export default ovrByPosFactory;
