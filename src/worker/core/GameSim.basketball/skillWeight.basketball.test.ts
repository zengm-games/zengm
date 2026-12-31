import { assert, describe, test } from "vitest";
import { getRebounderWeight } from "./rebounding.ts";
import { getPasserWeight } from "./shotSelection.ts";

describe.each([
	["assists", (rating: number) => getPasserWeight(rating, 1)],
	["offensive rebounds", (rating: number) => getRebounderWeight(rating, "orb")],
	["defensive rebounds", (rating: number) => getRebounderWeight(rating, "drb")],
])("%s", (_name, getWeight) => {
	const getIncrease = (rating: number) =>
		getWeight(rating + 0.1) / getWeight(rating);

	test("bad players still get some", () => {
		assert(getWeight(0) / getWeight(0.5) > 0.1);
	});

	test("the best players in the NBA get a lot more than average", () => {
		assert(getWeight(0.7) / getWeight(0.5) > 2);
	});

	test("getting better matters less for good players", () => {
		assert(getIncrease(0.8) < getIncrease(0.5));
	});

	test("somebody a bit better than the best players in the NBA doesn't get a crazy amount", () => {
		assert(getWeight(0.8) > getWeight(0.7));
		assert(getWeight(0.8) / getWeight(0.7) < 2.5);
	});

	test("somebody with a perfect rating is far beyond the best players in the NBA", () => {
		assert(getWeight(1) / getWeight(0.7) > 3.5);
	});
});
