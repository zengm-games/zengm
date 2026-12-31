import {
	processStats as processPlayerStatsBasketball,
	type StatSumsExtra,
} from "./processPlayerStats.basketball.ts";
import type {
	GameAttributesLeague,
	PlayerStatsToProcess,
	PlayerStatType,
} from "./types.ts";
import { defaultGameAttributes } from "./defaultGameAttributes.ts";

// The default getFantasyPoints is only for when the fantasyPoints setting does not matter. Otherwise, use the ui/worker versions of this function, which use the current league's setting
export const processPlayerStats = (
	ps: PlayerStatsToProcess,
	stats: Iterable<string>,
	statType?: PlayerStatType,
	bornYear?: number,
	{
		getFantasyPoints = () => defaultGameAttributes.fantasyPoints,
		keepWithNoStats,
		statSumsExtra,
	}: {
		getFantasyPoints?: () => GameAttributesLeague["fantasyPoints"];
		keepWithNoStats?: boolean;
		statSumsExtra?: StatSumsExtra;
	} = {},
) => {
	return processPlayerStatsBasketball(
		ps,
		stats,
		statType,
		bornYear,
		keepWithNoStats,
		statSumsExtra,
	);
};
