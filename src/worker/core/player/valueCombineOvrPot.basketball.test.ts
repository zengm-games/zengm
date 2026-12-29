import { assert, describe, test } from "vitest";
import { range } from "../../../common/utils.ts";
import { valueCombineOvrPotBasketball } from "./valueCombineOvrPot.basketball.ts";

describe("valueCombineOvrPotBasketball", () => {
	test("pot matters most for the youngest players, and not at all for old ones", () => {
		const getImportance = (age: number) =>
			valueCombineOvrPotBasketball(60, 80, age) -
			valueCombineOvrPotBasketball(60, 60, age);

		for (const age of range(19, 40)) {
			assert.isAtLeast(getImportance(age), getImportance(age + 1));
		}
		assert.isAbove(getImportance(19), 0);
		assert.strictEqual(getImportance(30), 0);
	});

	test("old players are worth less than their ovr, and it gets worse with age", () => {
		const getValue = (age: number) => valueCombineOvrPotBasketball(60, 60, age);

		assert.isBelow(getValue(30), 60);
		for (const age of range(27, 36)) {
			assert.isBelow(getValue(age + 1), getValue(age));
		}
	});

	test("ages outside of the normal range", () => {
		assert.strictEqual(
			valueCombineOvrPotBasketball(40, 60, 15),
			valueCombineOvrPotBasketball(40, 60, 20),
		);
		assert.strictEqual(
			valueCombineOvrPotBasketball(60, 60, 50),
			valueCombineOvrPotBasketball(60, 60, 36),
		);
	});
});
