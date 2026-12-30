import {
	processStats as processStatsBasketball,
	statFunctions as statFunctionsBasketball,
} from "../../common/processPlayerStats.basketball.ts";
import type { StatSumsExtra } from "../../common/processPlayerStats.basketball.ts";
import type { PlayerStats, PlayerStatType } from "../../common/types.ts";

export const processPlayerStats = (
	ps: PlayerStats,
	stats: Iterable<string>,
	statType?: PlayerStatType,
	bornYear?: number,
	keepWithNoStats?: boolean,
	statSumsExtra?: StatSumsExtra,
) => {
	return processStatsBasketball(
		ps,
		stats,
		statType,
		bornYear,
		keepWithNoStats,
		statSumsExtra,
	);
};

export const derivedPlayerStatKeys = Object.keys(statFunctionsBasketball);
