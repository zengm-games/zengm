import type { ScheduleGameWithoutKey } from "../../../common/types.ts";
import { orderBy } from "../../../common/utils.ts";
import { getSpecialGames } from "./getSpecialGames.ts";

/**
 * Like what newSchedule does, but for a season where some games were already played and the remaining games already have days. Each special game gets a day to itself, so later games are moved back a day. Special games that would have happened already are left out.
 */
export const addSpecialGamesToRemainingSchedule = (
	remainingGames: ScheduleGameWithoutKey[],
	numGamesPlayed: number,
): ScheduleGameWithoutKey[] => {
	const numGames = numGamesPlayed + remainingGames.length;

	const upcoming = orderBy(
		getSpecialGames()
			.map(({ tids, fraction }) => ({
				tids,
				index: Math.round(fraction * numGames) - numGamesPlayed,
			}))
			.filter(({ index }) => index >= 0),
		"index",
	).map(({ tids, index }) => ({
		tids,

		// Can't be in the middle of a day, so it goes before all the games that day
		day: remainingGames[index]?.day ?? Infinity,
	}));

	const schedule: ScheduleGameWithoutKey[] = [];
	let numDaysAdded = 0;
	const addSpecialGame = (
		{ tids }: (typeof upcoming)[number],
		dayBefore: number,
	) => {
		numDaysAdded += 1;
		schedule.push({
			homeTid: tids[0],
			awayTid: tids[1],
			day: dayBefore + numDaysAdded,
		});
	};

	for (const game of remainingGames) {
		while (upcoming[0] && upcoming[0].day <= game.day) {
			addSpecialGame(upcoming.shift()!, game.day - 1);
		}
		schedule.push({
			...game,
			day: game.day + numDaysAdded,
		});
	}

	// After all the other games
	const lastDay = remainingGames.at(-1)?.day ?? 0;
	for (const specialGame of upcoming) {
		addSpecialGame(specialGame, lastDay);
	}

	return schedule;
};
