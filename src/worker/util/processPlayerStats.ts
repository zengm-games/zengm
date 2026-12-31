import { statFunctions as statFunctionsBasketball } from "../../common/processPlayerStats.basketball.ts";
import type { StatSumsExtra } from "../../common/processPlayerStats.basketball.ts";
import { processPlayerStats as processPlayerStatsCommon } from "../../common/processPlayerStats.ts";
import type {
	PlayerStatsToProcess,
	PlayerStatType,
} from "../../common/types.ts";
import g from "./g.ts";

export const processPlayerStats = (
	ps: PlayerStatsToProcess,
	stats: Iterable<string>,
	statType?: PlayerStatType,
	bornYear?: number,
	keepWithNoStats?: boolean,
	statSumsExtra?: StatSumsExtra,
) => {
	return processPlayerStatsCommon(ps, stats, statType, bornYear, {
		getFantasyPoints: () => g.get("fantasyPoints"),
		keepWithNoStats,
		statSumsExtra,
	});
};

export const derivedPlayerStatKeys = Object.keys(statFunctionsBasketball);
