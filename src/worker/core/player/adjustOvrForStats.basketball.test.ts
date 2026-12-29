import { assert, describe, test } from "vitest";
import type { PlayerStats } from "../../../common/types.ts";
import { adjustOvrForStatsBasketball } from "./adjustOvrForStats.basketball.ts";

const OVR = 60;

const adjust = (
	...rows: { min: number; per: number | undefined; playoffs?: boolean }[]
) => {
	return adjustOvrForStatsBasketball(
		OVR,
		rows.map((row) => ({ playoffs: false, ...row })) as PlayerStats[],
	);
};

describe("adjustOvrForStatsBasketball", () => {
	test("no stats", () => {
		assert.strictEqual(adjust(), OVR);
		assert.strictEqual(adjust({ min: 0, per: 0 }), OVR);
		assert.strictEqual(adjust({ min: 2500, per: undefined }), OVR);
	});

	test("good and bad stats", () => {
		const good = adjust({ min: 2500, per: 22 });
		const bad = adjust({ min: 2500, per: 12 });
		assert.isAbove(good, OVR);
		assert.isBelow(bad, OVR);

		// PER should never matter much compared to ovr
		assert.isBelow(good - bad, 5);
	});

	test("stats matter less with fewer minutes", () => {
		const few = adjust({ min: 200, per: 22 });
		assert.isAbove(few, OVR);
		assert.isBelow(few, adjust({ min: 2500, per: 22 }));
	});

	test("the season before only matters if he didn't play enough", () => {
		const badSeason = { min: 2500, per: 12 };
		assert.strictEqual(
			adjust(badSeason, { min: 2500, per: 22 }),
			adjust({ min: 2500, per: 22 }),
		);
		assert.isBelow(
			adjust(badSeason, { min: 500, per: 22 }),
			adjust({ min: 500, per: 22 }),
		);
	});

	test("ignore playoffs", () => {
		assert.strictEqual(adjust({ min: 600, per: 30, playoffs: true }), OVR);
	});
});
