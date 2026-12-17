import { assert, beforeEach, describe, test } from "vitest";
import { resetCache, resetG } from "../../../test/helpers.ts";
import { PHASE } from "../../../common/constants.ts";
import { isTradeDeadline } from "../../../common/specialGames.ts";
import { range } from "../../../common/utils.ts";
import { idb } from "../../db/index.ts";
import { g, helpers } from "../../util/index.ts";
import { team } from "../index.ts";
import { initInProgressSeason } from "./initInProgressSeason.ts";

// 2 teams that played 4 games against each other and have 6 left
const NUM_PLAYED = 4;

describe("initInProgressSeason", () => {
	beforeEach(async () => {
		resetG();
		g.setWithoutSavingToDB("phase", PHASE.REGULAR_SEASON);
		g.setWithoutSavingToDB("allStarGame", null);

		const teams = helpers
			.addPopRank(helpers.getTeamsDefault().slice(0, 2))
			.map((t) => team.generate(t));
		await resetCache({
			teams,
			teamSeasons: teams.map((t) => ({
				...team.genSeasonRow(t),
				won: NUM_PLAYED / 2,
				lost: NUM_PLAYED / 2,
			})),
			schedule: range(5, 11).map((day) => ({
				gid: day,
				homeTid: 0,
				awayTid: 1,
				day,
			})),
		});
	});

	test("before the trade deadline", async () => {
		g.setWithoutSavingToDB("tradeDeadline", 0.6);
		await initInProgressSeason();

		assert.strictEqual(g.get("phase"), PHASE.REGULAR_SEASON);
		const schedule = await idb.cache.schedule.getAll();
		assert.strictEqual(schedule.length, 7);
		assert.strictEqual(
			schedule.findIndex((game) => isTradeDeadline(game.homeTid, game.awayTid)),
			2,
		);
		assert.deepStrictEqual(
			schedule.map((game) => game.day),
			range(5, 12),
		);
	});

	test("after the trade deadline", async () => {
		g.setWithoutSavingToDB("tradeDeadline", 0.2);
		await initInProgressSeason();

		assert.strictEqual(g.get("phase"), PHASE.AFTER_TRADE_DEADLINE);
		assert.strictEqual((await idb.cache.schedule.getAll()).length, 6);
	});

	test("no trade deadline", async () => {
		g.setWithoutSavingToDB("tradeDeadline", 1);
		await initInProgressSeason();

		assert.strictEqual(g.get("phase"), PHASE.REGULAR_SEASON);
		assert.strictEqual((await idb.cache.schedule.getAll()).length, 6);
	});

	test("budget levels of games already played", async () => {
		await initInProgressSeason();

		const t = (await idb.cache.teams.get(0))!;
		const [teamSeason] = await idb.cache.teamSeasons.getAll();
		assert.strictEqual(
			teamSeason!.expenseLevels.coaching,
			NUM_PLAYED * t.budget.coaching,
		);
	});
});
