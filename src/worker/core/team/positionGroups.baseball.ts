import { NUM_STARTING_PITCHERS } from "../../../common/constants.baseball.ts";
import type { Position } from "../../../common/types.baseball.ts";
import {
	DEF_POSITIONS_DH,
	getDepthDefense,
	getDepthPitchers,
} from "./genDepth.baseball.ts";
import type { PositionGroupPlayer } from "./ovrByPosFactory.ts";

type Player = {
	ratings: {
		ovrs?: Record<string, number> | undefined;
		pos: string;
	};
};

type GetValue<P> = (p: P, pos: string) => number;

// How many bench players are shown at each position in roster composition, after the starters. In games, the best available player replaces an injured starter, so any bench player can be a backup at several positions. More than one is shown at each position, otherwise a team with one good utility player would look deep everywhere.
const NUM_BENCH = {
	batters: 3,
	SP: 3,
	RP: 5,
};

const isPitcher = (p: Player) =>
	p.ratings.pos === "SP" || p.ratings.pos === "RP";

// The starters at each position in the depth chart
const getStartersByPos = <P extends Player>(players: P[]) => {
	const startersByPos = new Map<string, P[]>();
	if (players.length === 0) {
		return startersByPos;
	}

	// Hypothetical additions can change every starter, so always build fresh depth charts using the original roster order. Players are identified by index because some have no pid yet, like draft prospects.
	const depthPlayers = players.map((p, i) => ({
		pid: i,
		ratings: p.ratings as {
			ovrs: Record<Position, number>;
			pos: Position;
		},
	}));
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

	return startersByPos;
};

const getNonStarters = <P extends Player>(
	players: P[],
	startersByPos: Map<string, P[]>,
) => {
	const starters = new Set(Array.from(startersByPos.values()).flat());
	return players.filter((p) => !starters.has(p));
};

const withValues = <P>(players: P[], pos: string, getValue: GetValue<P>) =>
	players
		.map((p) => ({ p, value: getValue(p, pos) }))
		.sort((a, b) => b.value - a.value);

// Starters come first, even if a bench player is better at their position, because the starters are who actually play
const getGroup = <P>(
	pos: string,
	starters: P[],
	bench: P[],
	getValue: GetValue<P>,
): PositionGroupPlayer<P>[] => [
	...withValues(starters, pos, getValue),
	...withValues(bench, pos, getValue),
];

// For team ovr, each player counts once: starters at their depth chart position, and everyone else at their natural position
export const getCountedPositionGroups = <P extends Player>(
	players: P[],
	{ getValue }: { getValue: GetValue<P> },
) => {
	const startersByPos = getStartersByPos(players);
	const benchByPos = Map.groupBy(
		getNonStarters(players, startersByPos),
		(p) => p.ratings.pos,
	);

	const groups = new Map<string, PositionGroupPlayer<P>[]>();
	for (const pos of new Set([...startersByPos.keys(), ...benchByPos.keys()])) {
		groups.set(
			pos,
			getGroup(
				pos,
				startersByPos.get(pos) ?? [],
				benchByPos.get(pos) ?? [],
				getValue,
			),
		);
	}
	return groups;
};

// For roster composition, the bench at each position is the best of the non-starters there, so the same bench player can be shown at several positions
export const getDisplayPositionGroups = <P extends Player>(
	players: P[],
	{
		getNumStarters,
		getValue,
	}: {
		getNumStarters: (pos: string) => number;
		getValue: GetValue<P>;
	},
) => {
	const startersByPos = getStartersByPos(players);

	const groups = new Map<string, PositionGroupPlayer<P>[]>();
	const addGroup = (pos: string, candidates: P[], numBench: number) => {
		const bench = withValues(candidates, pos, getValue)
			.slice(0, numBench)
			.map(({ p }) => p);
		const group = getGroup(pos, startersByPos.get(pos) ?? [], bench, getValue);
		if (group.length > 0) {
			groups.set(pos, group);
		}
	};

	const nonStarters = getNonStarters(players, startersByPos);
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
