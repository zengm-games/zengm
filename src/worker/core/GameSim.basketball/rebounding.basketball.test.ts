import { assert, describe, test } from "vitest";
import { getRebounderWeight } from "./rebounding.ts";

describe("getRebounderWeight", () => {
	const getIncrease = (type: "orb" | "drb") =>
		getRebounderWeight(0.6, type) / getRebounderWeight(0.5, type);

	test("skill matters more for offensive rebounds", () => {
		assert(getIncrease("orb") > getIncrease("drb"));
	});
});
