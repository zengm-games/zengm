import { assert, test } from "vitest";
import addDaysToSchedule from "./addDaysToSchedule.ts";
import { packSchedule } from "./packSchedule.ts";

test("moves games to the first day when both teams are available", () => {
	const tids = packSchedule([
		[0, 1],
		[0, 2],
		[3, 4],
		[2, 3],
		[1, 4],
	]);

	assert.deepStrictEqual(
		addDaysToSchedule(tids.map(([homeTid, awayTid]) => ({ homeTid, awayTid }))),
		[
			{ homeTid: 0, awayTid: 1, day: 1 },
			{ homeTid: 3, awayTid: 4, day: 1 },
			{ homeTid: 0, awayTid: 2, day: 2 },
			{ homeTid: 1, awayTid: 4, day: 2 },
			{ homeTid: 2, awayTid: 3, day: 3 },
		],
	);
});
