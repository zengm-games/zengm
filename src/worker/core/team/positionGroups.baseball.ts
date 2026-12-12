import { NUM_STARTING_PITCHERS } from "../../../common/constants.baseball.ts";
import type { Position } from "../../../common/types.baseball.ts";
import {
	DEF_POSITIONS_DH,
	getDepthDefense,
	getDepthPitchers,
} from "./genDepth.baseball.ts";

type Player = {
	ratings: {
		ovrs?: Record<string, number> | undefined;
		pos: string;
	};
};

export type PositionGroupPlayer<P> = {
	p: P;
	value: number;
};

// How many bench players count at each position, after the starters. In games, the best available player replaces an injured starter, so any bench player can be a backup at several positions. More than one counts at each position, otherwise a team with one good utility player would look deep everywhere.
const NUM_BENCH = {
	batters: 3,
	SP: 3,
	RP: 5,
};

const isPitcher = (p: Player) =>
	p.ratings.pos === "SP" || p.ratings.pos === "RP";

// Players counted at each position, sorted by value. Starters come from the depth chart, and the bench at each position is the best of the other players there, so the same bench player can be in several groups.
export const getPositionGroups = <P extends Player>(
	players: P[],
	{
		getNumStarters,
		getValue,
	}: {
		getNumStarters: (pos: string) => number;
		getValue: (p: P, pos: string) => number;
	},
) => {
	const groups = new Map<string, PositionGroupPlayer<P>[]>();
	if (players.length === 0) {
		return groups;
	}

	// Hypothetical additions can change every starter, so always build fresh depth charts using the original roster order. Players are identified by index because some have no pid yet, like draft prospects.
	const depthPlayers = players.map((p, i) => ({
		pid: i,
		ratings: p.ratings as {
			ovrs: Record<Position, number>;
			pos: Position;
		},
	}));
	const startersByPos = new Map<string, P[]>();
	const starters = new Set<P>();
	const addStarter = (index: number, pos: string) => {
		const p = players[index]!;
		if (starters.has(p)) {
			return;
		}
		starters.add(p);
		const posStarters = startersByPos.get(pos);
		if (posStarters) {
			posStarters.push(p);
		} else {
			startersByPos.set(pos, [p]);
		}
	};
	const startingPositionPlayers = getDepthDefense(depthPlayers, true).slice(
		0,
		DEF_POSITIONS_DH.length,
	);
	for (const [i, index] of startingPositionPlayers.entries()) {
		addStarter(index, DEF_POSITIONS_DH[i]!);
	}
	for (const index of getDepthPitchers(depthPlayers).slice(
		0,
		NUM_STARTING_PITCHERS,
	)) {
		addStarter(index, "SP");
	}

	const byValue = (
		a: PositionGroupPlayer<P>,
		b: PositionGroupPlayer<P>,
	): number => b.value - a.value;
	const addGroup = (
		pos: string,
		candidates: P[],
		numFromCandidates: number,
	) => {
		const fromCandidates = candidates
			.map((p) => ({ p, value: getValue(p, pos) }))
			.sort(byValue)
			.slice(0, numFromCandidates);
		const fromStarters = (startersByPos.get(pos) ?? []).map((p) => ({
			p,
			value: getValue(p, pos),
		}));
		const group = [...fromStarters, ...fromCandidates].sort(byValue);
		if (group.length > 0) {
			groups.set(pos, group);
		}
	};

	const nonStarters = players.filter((p) => !starters.has(p));
	const benchBatters = nonStarters.filter((p) => !isPitcher(p));
	const benchPitchers = nonStarters.filter(isPitcher);
	for (const pos of DEF_POSITIONS_DH) {
		addGroup(pos, benchBatters, NUM_BENCH.batters);
	}
	addGroup("SP", benchPitchers, NUM_BENCH.SP);

	// Relievers aren't starters in the depth chart. Every pitcher outside the rotation is in the bullpen, and the best of them count as starters because several relievers play in a typical game.
	addGroup("RP", benchPitchers, getNumStarters("RP") + NUM_BENCH.RP);

	return groups;
};
