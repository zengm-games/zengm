import { assert, describe, test } from "vitest";
import { GarbageTime } from "./GarbageTime.ts";

// With no remaining time, the standard deviation is 2, so the level goes from 0 at a lead of 4 to 1 at a lead of 8
const params = { sdPerSqrtTime: 1, sdNoTime: 2, zStart: 2, zFull: 4 };

const bothRest: [{ restInGarbageTime: true }, { restInGarbageTime: true }] = [
	{ restInGarbageTime: true },
	{ restInGarbageTime: true },
];

const getLevel = (margin: number, remainingTime: number) => {
	const garbageTime = new GarbageTime(params, bothRest);
	garbageTime.update(margin, remainingTime);
	return garbageTime.level;
};

describe("level", () => {
	test("ramps up with the lead, for either team", () => {
		assert.strictEqual(getLevel(4, 0), 0);
		assert.strictEqual(getLevel(6, 0), 0.5);
		assert.strictEqual(getLevel(-6, 0), 0.5);
		assert.strictEqual(getLevel(8, 0), 1);
		assert.strictEqual(getLevel(20, 0), 1);
	});

	test("same lead means less with more time remaining", () => {
		assert.strictEqual(getLevel(8, 12), 0);
	});

	test("only goes down after the lead shrinks enough", () => {
		const garbageTime = new GarbageTime(params, bothRest);
		garbageTime.update(8, 0);
		garbageTime.update(7, 0);
		assert.strictEqual(garbageTime.level, 1);
		garbageTime.update(0, 0);
		assert.strictEqual(garbageTime.level, 0);
	});
});

test("getRestLevel is 0 only for a team that does not rest players", () => {
	const garbageTime = new GarbageTime(params, [
		{ restInGarbageTime: false },
		{ restInGarbageTime: true },
	]);
	garbageTime.update(8, 0);
	assert.strictEqual(garbageTime.level, 1);
	assert.strictEqual(garbageTime.getRestLevel(0), 0);
	assert.strictEqual(garbageTime.getRestLevel(1), 1);
});
