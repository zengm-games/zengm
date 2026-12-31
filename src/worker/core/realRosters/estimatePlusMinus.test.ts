import { assert, test } from "vitest";
import { estimatePlusMinus } from "./estimatePlusMinus.ts";

const row = { season: 2027, abbrev: "BOS", jerseyNumber: "1" };

// 100 possessions per 48 minutes
const teamStats = {
	gp: 1,
	min: 240,
	pts: 110,
	oppPts: 100,
	fg: 40,
	fga: 100,
	fta: 0,
	orb: 0,
	drb: 60,
	tov: 0,
	oppFg: 40,
	oppFga: 100,
	oppFta: 0,
	oppOrb: 0,
	oppDrb: 60,
	oppTov: 0,
};

test("converts from per 100 possessions to a total", () => {
	assert.strictEqual(
		estimatePlusMinus({ ...row, min: 24, pm100: 10 }, teamStats),
		5,
	);
});

test("undefined when data is missing", () => {
	assert.strictEqual(
		estimatePlusMinus({ ...row, min: 24 }, teamStats),
		undefined,
	);
	assert.strictEqual(
		estimatePlusMinus({ ...row, min: 24, pm100: 10 }, undefined),
		undefined,
	);
});
