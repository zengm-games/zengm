import { orderBy } from "../../../common/utils.ts";

/**
 * Real schedules are more spread out than the ones BBGM generates, about 2 days per game for each team rather than about 1. That matters because many things happen every day rather than every game, like injuries healing, AI teams making trades, and free agents lowering their demands.
 *
 * This sorts games by the first day when both teams have finished their previous games, so addDaysToSchedule will put them on fewer days. Every team still plays the same games in the same order.
 */
export const packSchedule = (tids: [number, number][]) => {
	const numDaysByTid = new Map<number, number>();

	const games = tids.map((matchup) => {
		const day = Math.max(...matchup.map((tid) => numDaysByTid.get(tid) ?? 0));
		for (const tid of matchup) {
			numDaysByTid.set(tid, day + 1);
		}
		return { matchup, day };
	});

	return orderBy(games, "day").map(({ matchup }) => matchup);
};
