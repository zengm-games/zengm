import { possessions } from "../../../common/possessions.basketball.ts";
import type {
	BasketballStats,
	BasketballTeamStats,
} from "./loadStats.basketball.ts";

const NUM_PLAYERS_ON_COURT = 5;

// The raw data has plus/minus per 100 possessions, but not the total, which BBGM stores like any other stat. While the season is in progress, it is needed to recompute pm100 and onOff100 after each game.
export const estimatePlusMinus = (
	{ min, pm100 }: BasketballStats["stats"][string][number],
	teamStats: BasketballTeamStats | undefined,
) => {
	if (min === undefined || pm100 === undefined || !teamStats?.min) {
		return undefined;
	}

	const teamPoss = possessions(teamStats);
	if (teamPoss === undefined) {
		return undefined;
	}

	const possPerMinute = teamPoss / (teamStats.min / NUM_PLAYERS_ON_COURT);
	return Math.round((pm100 / 100) * possPerMinute * min);
};
