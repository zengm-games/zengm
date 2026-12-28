import { assert, describe, test } from "vitest";
import { getTypeFactors, SHOT_SELECTION_TYPES } from "./shotSelection.ts";

const DEFAULTS = {
	midRangeTendencyFactor: 1,
	threePointers: true,
	threePointTendencyFactor: 1,
};

// An average team with default settings
const DEFAULT_FRACTIONS = {
	atRim: 0.24,
	lowPost: 0.61 * 0.755 - 0.24,
	midRange: 0.61 * 0.245,
	threePointer: 0.39,
};

// How often would that team take each type of shot with these settings?
const getFractions = (settings: Partial<typeof DEFAULTS>) => {
	const typeFactors = getTypeFactors({ ...DEFAULTS, ...settings });
	const weights = SHOT_SELECTION_TYPES.map(
		(type, i) => typeFactors[i]! * DEFAULT_FRACTIONS[type],
	);
	const sum = Math.sumPrecise(weights);
	assert.approximately(sum, 1, 0.001);
	return Object.fromEntries(
		SHOT_SELECTION_TYPES.map((type, i) => [type, weights[i]! / sum]),
	);
};

describe("getTypeFactors", () => {
	test("default settings change nothing", () => {
		for (const factor of getTypeFactors(DEFAULTS)) {
			assert.approximately(factor, 1, 1e-9);
		}
	});

	test("multiplies the number of three pointers", () => {
		const fractions = getFractions({ threePointTendencyFactor: 0.5 });
		assert.approximately(fractions.threePointer!, 0.195, 0.001);
		assert.approximately(fractions.midRange!, 0.805 * 0.245, 0.001);
	});

	test("multiplies the number of mid-range shots, without changing the number of three pointers", () => {
		const fractions = getFractions({ midRangeTendencyFactor: 2 });
		assert.approximately(fractions.midRange!, 2 * 0.61 * 0.245, 0.001);
		assert.approximately(fractions.threePointer!, 0.39, 0.001);
	});

	test("huge factors still leave some other shots", () => {
		const fractions = getFractions({
			midRangeTendencyFactor: 100,
			threePointTendencyFactor: 100,
		});
		assert.approximately(fractions.threePointer!, 0.98, 0.001);
		assert(fractions.atRim! > 0);
	});

	test("almost nobody shoots from there with no three point line", () => {
		const fractions = getFractions({ threePointers: false });
		assert(fractions.threePointer! > 0);
		assert(fractions.threePointer! < 0.001);
	});
});
