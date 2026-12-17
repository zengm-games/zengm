import { g } from "../../util/index.ts";
import {
	ALL_STAR_GAME_TIDS,
	TRADE_DEADLINE_TIDS,
} from "../../../common/specialGames.ts";

// Special games that happen during the regular season according to the league settings. fraction is how much of the regular season is played before it.
export const getSpecialGames = () => {
	const specialGames: {
		tids: typeof ALL_STAR_GAME_TIDS | typeof TRADE_DEADLINE_TIDS;
		fraction: number;
	}[] = [];

	const tradeDeadline = g.get("tradeDeadline");
	if (tradeDeadline < 1) {
		specialGames.push({
			tids: TRADE_DEADLINE_TIDS,
			fraction: tradeDeadline,
		});
	}

	const allStarGame = g.get("allStarGame");
	if (allStarGame !== null && allStarGame >= 0) {
		specialGames.push({
			tids: ALL_STAR_GAME_TIDS,
			fraction: allStarGame,
		});
	}

	return specialGames;
};
