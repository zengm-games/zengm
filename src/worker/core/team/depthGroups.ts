import type { DepthGroupType } from "../../../common/types.ts";

// The groups before the bench at a position (or rating in basketball), in order. Usually just the starters, but in hockey it's each line or defense pair.
export type DepthGroupConfig = {
	type: Exclude<DepthGroupType, "bench">;
	numPlayers: number;
};

// A slice of the players at a position, in the order they count towards team ovr
export type DepthGroup = {
	type: DepthGroupType;
	// Counting from 1 within its type, like Line 2
	number: number;
	start: number;
	end: number;
};

// Players at a position (or rating in basketball) in the order they count towards team ovr. weight * value is each player's part of team ovr, before scaling.
export type KeyDepth<P> = {
	groups: DepthGroup[];
	players: { p: P; value: number; weight: number }[];
};

// The configured groups, then the bench with everyone else
export const getDepthGroups = (
	configs: DepthGroupConfig[],
	numPlayers: number,
) => {
	const groups: DepthGroup[] = [];
	const numByType = new Map<DepthGroupType, number>();
	let start = 0;
	for (const { type, numPlayers: numInGroup } of configs) {
		const number = (numByType.get(type) ?? 0) + 1;
		numByType.set(type, number);
		groups.push({ type, number, start, end: start + numInGroup });
		start += numInGroup;
	}
	groups.push({
		type: "bench",
		number: 1,
		start,
		end: Math.max(start, numPlayers),
	});
	return groups;
};

export const getNumBeforeBench = (configs: DepthGroupConfig[]) => {
	let numPlayers = 0;
	for (const config of configs) {
		numPlayers += config.numPlayers;
	}
	return numPlayers;
};
