import { assert, describe, test } from "vitest";
import {
	getPlayFactor,
	getRestFactor,
	isExhausted,
	updateEnergy,
} from "./energy.ts";

const play = (
	minutes: number,
	{ endurance = 0.5, fatigueFactor = 1, playoffs = false } = {},
) =>
	updateEnergy(1, {
		endurance,
		fatigueFactor,
		minutes,
		onCourt: true,
		playoffs,
	});

describe("updateEnergy", () => {
	test("goes down on the court and up on the bench", () => {
		const tired = play(8);
		assert(tired < 1);

		const rested = updateEnergy(tired, {
			endurance: 0.5,
			fatigueFactor: 1,
			minutes: 2,
			onCourt: false,
			playoffs: false,
		});
		assert(rested > tired);
	});

	test("always from 0 to 1", () => {
		assert.strictEqual(play(1000), 0);
		assert.strictEqual(
			updateEnergy(0, {
				endurance: 0.5,
				fatigueFactor: 1,
				minutes: 1000,
				onCourt: false,
				playoffs: false,
			}),
			1,
		);
	});

	test("players with more endurance get tired slower", () => {
		assert(play(8, { endurance: 0.8 }) > play(8, { endurance: 0.3 }));
	});

	test("players get tired slower in the playoffs", () => {
		assert(play(8, { playoffs: true }) > play(8));
	});

	test("depends on the fatigue setting", () => {
		assert(play(8, { fatigueFactor: 0.5 }) > play(8));
		assert(play(8, { fatigueFactor: 2 }) < play(8));
		assert.strictEqual(play(8, { fatigueFactor: 0 }), 1);
	});
});

describe("getPlayFactor", () => {
	test("rested players are not affected", () => {
		assert.strictEqual(getPlayFactor(1), 1);
	});

	test("small effect for a normal number of minutes in a row", () => {
		const factor = getPlayFactor(play(10));
		assert(factor < 1);
		assert(factor > 0.95);
	});

	test("even a player with nothing left can still play", () => {
		assert(getPlayFactor(0) > 0.8);
	});
});

describe("getRestFactor", () => {
	test("needing rest matters a lot more to a coach than how well he plays right now", () => {
		const energy = play(10);
		assert(1 - getRestFactor(energy, 0) > 5 * (1 - getPlayFactor(energy)));
	});

	test("being very tired matters much more than being a little tired", () => {
		assert(1 - getRestFactor(0.7, 0) > 5 * (1 - getRestFactor(0.9, 0)));
	});

	test("even with nothing left, better players are still better than worse ones", () => {
		assert(getRestFactor(0, 0) > 0);
	});

	test("matters less at the end of a game", () => {
		const energy = play(10);
		assert(getRestFactor(energy, 6) > getRestFactor(energy, 1));
		assert(getRestFactor(energy, 1) > getRestFactor(energy, 0));
		assert.strictEqual(getRestFactor(1, 6), 1);
	});
});

test("isExhausted", () => {
	assert(!isExhausted(play(6)));
	assert(isExhausted(play(20)));
});
