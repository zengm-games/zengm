import { assert, describe, test } from "vitest";
import { getRebounderWeight } from "./rebounding.ts";

describe("getRebounderWeight", () => {
	const getIncrease = (rebounding: number, type: "orb" | "drb") =>
		getRebounderWeight(rebounding + 0.1, type) /
		getRebounderWeight(rebounding, type);

	test("the best rebounders still get a lot more by improving", () => {
		for (const type of ["orb", "drb"] as const) {
			assert(getIncrease(0.8, type) > getIncrease(0.5, type));
		}
	});

	test("skill matters more for offensive rebounds", () => {
		assert(getIncrease(0.6, "orb") > getIncrease(0.6, "drb"));
	});

	test("bad rebounders still get some", () => {
		for (const type of ["orb", "drb"] as const) {
			const bad = getRebounderWeight(0, type);
			const average = getRebounderWeight(0.5, type);
			assert(bad / average > 0.2);
		}
	});
});
