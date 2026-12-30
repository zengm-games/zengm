import processStatsBasketball from "./processStats.basketball.ts";
import type {
	TeamStatAttr,
	TeamStatType,
	TeamStats,
} from "../../../common/types.ts";

const processStats = (
	ts: TeamStats,
	stats: Readonly<TeamStatAttr[]>,
	playoffs: boolean,
	statType: TeamStatType,
) => {
	return processStatsBasketball(ts, stats, playoffs, statType);
};

export default processStats;
