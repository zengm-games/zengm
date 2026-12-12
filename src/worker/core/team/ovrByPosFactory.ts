import { POSITION_COUNTS } from "../../../common/constants.ts";
import { NUM_STARTING_PITCHERS } from "../../../common/constants.baseball.ts";
import type { Position } from "../../../common/types.baseball.ts";
import {
	DEF_POSITIONS_DH,
	getDepthDefense,
	getDepthPitchers,
} from "./genDepth.baseball.ts";
import type { Depth } from "./ovr.ts";

type Player = {
	value: number;
	ratings: {
		ovr: number;
		ovrs?: Record<string, number> | undefined;
		pos: string;
	};
};

type PlayerInfo<P extends Player = Player> = {
	p: P;
	pos: string;
	value: number;
};
type Group = { pos: string; values: number[]; terms: number[] };

const getPlayerInfo = <P extends Player>(
	players: P[],
	useValue: boolean | undefined,
	orderedPlayers = players,
): PlayerInfo<P>[] => {
	const baseballPositions = new Map<Player, string>();
	if (__SPORT === "baseball" && players.length > 0) {
		// Hypothetical additions can change every starter, so always build fresh
		// depth charts using the original roster order. Players are identified by
		// index because some have no pid yet, like draft prospects.
		const depthPlayers = players.map((p, i) => ({
			pid: i,
			ratings: p.ratings as {
				ovrs: Record<Position, number>;
				pos: Position;
			},
		}));
		const startingPositionPlayers = getDepthDefense(depthPlayers, true).slice(
			0,
			DEF_POSITIONS_DH.length,
		);
		for (const [i, index] of startingPositionPlayers.entries()) {
			baseballPositions.set(players[index]!, DEF_POSITIONS_DH[i]!);
		}
		const startingPitchers = getDepthPitchers(depthPlayers).slice(
			0,
			NUM_STARTING_PITCHERS,
		);
		for (const index of startingPitchers) {
			const p = players[index]!;
			if (!baseballPositions.has(p)) {
				baseballPositions.set(p, "SP");
			}
		}
	}

	return orderedPlayers.map((p) => {
		const pos = baseballPositions.get(p) ?? p.ratings.pos;
		const posOvr = p.ratings.ovrs?.[pos] ?? p.ratings.ovr;

		let value;
		if (useValue) {
			value = p.value;
			if (pos !== p.ratings.pos) {
				// value reflects the player's natural position, so adjust it for how well they play the position they were assigned to in the depth chart. Otherwise a good pitcher playing catcher counts as a good catcher.
				value += posOvr - p.ratings.ovr;
			}
		} else {
			value = posOvr;
		}

		return { p, pos, value };
	});
};

const groupValues = (playerInfo: PlayerInfo[], onlyPos?: string) => {
	const valuesByPos: Record<string, number[]> = {};
	for (const { pos, value } of playerInfo) {
		if (onlyPos !== undefined && onlyPos !== pos) {
			continue;
		}
		if (!valuesByPos[pos]) {
			valuesByPos[pos] = [];
		}
		valuesByPos[pos].push(value);
	}
	return Object.entries(valuesByPos);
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
) => {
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

	const getTerms = (
		pos: string,
		values: number[],
		depth: Depth,
		coefficients?: number[],
	) => {
		const minLength = weightsByPos[pos]!.length;
		const start = depth === "bench" ? minLength : 0;
		const count =
			depth === "starters" ? minLength : Math.max(values.length, minLength);
		const terms = [];
		for (let i = start; i < count; i++) {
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
			depth = "starters",
			onlyPos,
			useValue,
		}: { depth?: Depth; onlyPos?: string; useValue?: boolean },
	) => {
		const playerInfo = getPlayerInfo(players, useValue);
		playerInfo.sort((a, b) => b.value - a.value);

		let predictedMOV = intercept;
		for (const [pos, values] of groupValues(playerInfo, onlyPos)) {
			predictedMOV = addTerms(predictedMOV, getTerms(pos, values, depth));
		}

		// The scale was fit for starters rated by ovr, so it doesn't apply to bench players or value
		return onlyPos || depth !== "starters" || useValue
			? predictedMOV
			: scale(predictedMOV);
	};

	// Players at a position in the order they count towards ovr, with the value used for each. The first numStarters of them are the starters.
	const getDepth = <P extends Player>(players: P[], pos: string) => {
		const playerInfo = getPlayerInfo(players, false).filter(
			(info) => info.pos === pos,
		);
		playerInfo.sort((a, b) => b.value - a.value);

		return {
			numStarters: weightsByPos[pos]!.length,
			players: playerInfo.map(({ p, value }) => ({ p, value })),
		};
	};

	// Same as ovr with depth "all" and useValue. A preparation belongs to one roster at a point in time. Then you can more efficiently evaluate how adding one player to the team changes ovr, for a set of candidate players (such as draft prospects or free agents). Overall this is just like 2% faster for simming an entire season in FBGM, so not a huge improvement given the complexity, but maybe worth it.
	const prepareWholeRoster = (players: Player[]) => {
		const coefficientsByPos: Record<string, number[]> = {};
		const getWholeRosterTerms = (pos: string, values: number[]) =>
			getTerms(pos, values, "all", (coefficientsByPos[pos] ??= []));

		if (__SPORT === "baseball") {
			const sorted = players.toSorted((a, b) => b.value - a.value);
			const evaluate = (candidate?: Player) => {
				const roster = candidate ? [...players, candidate] : players;
				let orderedPlayers = sorted;
				if (candidate) {
					orderedPlayers = sorted.slice();
					let index = 0;
					// Appended candidates follow existing equal-valued players.
					while (
						index < sorted.length &&
						sorted[index]!.value >= candidate.value
					) {
						index += 1;
					}
					orderedPlayers.splice(index, 0, candidate);
				}
				let predictedMOV = intercept;
				for (const [pos, values] of groupValues(
					getPlayerInfo(roster, true, orderedPlayers),
				)) {
					predictedMOV = addTerms(
						predictedMOV,
						getWholeRosterTerms(pos, values),
					);
				}
				return predictedMOV;
			};

			return {
				baseline: evaluate(),
				withPlayer: (p: Player) => evaluate(p),
			};
		}

		const playerInfo = getPlayerInfo(players, true);
		playerInfo.sort((a, b) => b.value - a.value);
		const groups: Group[] = groupValues(playerInfo).map(([pos, values]) => ({
			pos,
			values,
			terms: getWholeRosterTerms(pos, values),
		}));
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

	return { getDepth, ovr, prepareWholeRoster };
};

export default ovrByPosFactory;
