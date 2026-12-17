import { assert, beforeEach, describe, test } from "vitest";
import { resetG } from "../../../test/helpers.ts";
import { g } from "../../util/index.ts";
import {
	ALL_STAR_GAME_TIDS,
	TRADE_DEADLINE_TIDS,
} from "../../../common/specialGames.ts";
import { addSpecialGamesToRemainingSchedule } from "./addSpecialGamesToRemainingSchedule.ts";

// 2 games per day, starting on day 6 after 10 games were played. 20 games total.
const numGamesPlayed = 10;
const remainingGames = [6, 7, 8, 9, 10].flatMap((day) => [
	{ homeTid: 0, awayTid: 1, day },
	{ homeTid: 2, awayTid: 3, day },
]);

const getSummary = (
	schedule: ReturnType<typeof addSpecialGamesToRemainingSchedule>,
) =>
	schedule.map(({ homeTid, awayTid, day }) => {
		if (homeTid === TRADE_DEADLINE_TIDS[0]) {
			return [day, "deadline"];
		}
		if (
			homeTid === ALL_STAR_GAME_TIDS[0] &&
			awayTid === ALL_STAR_GAME_TIDS[1]
		) {
			return [day, "allStar"];
		}
		return [day, homeTid];
	});

describe("addSpecialGamesToRemainingSchedule", () => {
	beforeEach(() => {
		resetG();
	});

	test("special games get their own days", () => {
		g.setWithoutSavingToDB("tradeDeadline", 0.6);
		g.setWithoutSavingToDB("allStarGame", 0.75);

		assert.deepStrictEqual(
			getSummary(
				addSpecialGamesToRemainingSchedule(remainingGames, numGamesPlayed),
			),
			[
				[6, 0],
				[6, 2],
				[7, "deadline"],
				[8, 0],
				[8, 2],

				// Would be between the 2 games this day, so it's before both
				[9, "allStar"],
				[10, 0],
				[10, 2],
				[11, 0],
				[11, 2],
				[12, 0],
				[12, 2],
			],
		);
	});

	test("both on the same day", () => {
		g.setWithoutSavingToDB("tradeDeadline", 0.5);
		g.setWithoutSavingToDB("allStarGame", 0.5);

		assert.deepStrictEqual(
			getSummary(
				addSpecialGamesToRemainingSchedule(remainingGames, numGamesPlayed),
			).slice(0, 4),
			[
				[6, "deadline"],
				[7, "allStar"],
				[8, 0],
				[8, 2],
			],
		);
	});

	test("after all other games", () => {
		g.setWithoutSavingToDB("tradeDeadline", 1);
		g.setWithoutSavingToDB("allStarGame", 1);

		assert.deepStrictEqual(
			getSummary(
				addSpecialGamesToRemainingSchedule(remainingGames, numGamesPlayed),
			).slice(-2),
			[
				[10, 2],
				[11, "allStar"],
			],
		);
	});

	test("skip special games that already happened or are disabled", () => {
		g.setWithoutSavingToDB("tradeDeadline", 0.4);
		g.setWithoutSavingToDB("allStarGame", null);

		assert.deepStrictEqual(
			addSpecialGamesToRemainingSchedule(remainingGames, numGamesPlayed),
			remainingGames,
		);
	});
});
