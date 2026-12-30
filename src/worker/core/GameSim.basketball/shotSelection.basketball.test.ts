import { assert, describe, test } from "vitest";
import {
	getPasserWeight,
	getRelativeTypeFraction,
	getShootingFoulFactor,
	getShotWeights,
	getTypeFactors,
	SHOT_SELECTION_TYPES,
	SHOT_TYPE_INFO,
} from "./shotSelection.ts";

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
		for (const threePointTendencyFactor of [0.5, 1.5, 2]) {
			const fractions = getFractions({ threePointTendencyFactor });
			assert.approximately(
				fractions.threePointer!,
				0.39 * threePointTendencyFactor,
				0.001,
			);
		}
	});

	test("mid-range shots replace three pointers", () => {
		for (const settings of [
			{ threePointTendencyFactor: 0.5 },
			{ threePointTendencyFactor: 0 },
			{ threePointers: false },
		]) {
			const fractions = getFractions(settings);
			assert.approximately(fractions.atRim!, DEFAULT_FRACTIONS.atRim, 0.001);
			assert.approximately(
				fractions.lowPost!,
				DEFAULT_FRACTIONS.lowPost,
				0.001,
			);
		}
	});

	test("lots of three pointers replace all other shots", () => {
		const fractions = getFractions({ threePointTendencyFactor: 2 });
		assert.approximately(fractions.midRange!, 0.22 * 0.245, 0.001);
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

describe("getShotWeights", () => {
	const getShots = (
		compositeRating: Record<string, number>,
		typeFactors = getTypeFactors(DEFAULTS),
	) => {
		const weights = getShotWeights(
			{
				dribbling: 0.5,
				drawingFouls: 0.5,
				shootingAtRim: 0.5,
				shootingFT: 0.5,
				shootingLowPost: 0.5,
				shootingMidRange: 0.5,
				shootingThreePointer: 0.5,
				shotSelection: 0.5,
				usage: 0.25,
				...compositeRating,
			},
			typeFactors,
		);
		const total = Math.sumPrecise(weights);
		return {
			fractions: Object.fromEntries(
				SHOT_SELECTION_TYPES.map((type, i) => [type, weights[i]! / total]),
			),
			total,
		};
	};

	const average = getShots({});

	test("good ball handlers get closer to the basket, without changing how much they shoot", () => {
		const shots = getShots({ dribbling: 0.7 });
		assert(shots.fractions.atRim! > average.fractions.atRim!);
		assert(shots.fractions.lowPost! > average.fractions.lowPost!);
		assert(shots.fractions.midRange! < average.fractions.midRange!);
		assert(shots.fractions.threePointer! < average.fractions.threePointer!);
		assert.approximately(shots.total, average.total, 1e-9);
	});

	test("bad ball handlers still get inside without the ball", () => {
		assert.deepStrictEqual(getShots({ dribbling: 0.2 }), average);
	});

	test("3 point shooting only affects how much a player shoots when teams take 3s", () => {
		const getIncrease = (threePointTendencyFactor: number) => {
			const settings = { ...DEFAULTS, threePointTendencyFactor };
			return (
				getShots({ shootingThreePointer: 0.7 }, getTypeFactors(settings))
					.total / getShots({}, getTypeFactors(settings)).total
			);
		};
		assert(getIncrease(1) > 1.05);
		assert.approximately(getIncrease(0), 1, 0.01);
	});

	test("even a perfect scorer doesn't take more than about half of his team's shots", () => {
		const perfect = getShots({
			dribbling: 1,
			drawingFouls: 1,
			shootingAtRim: 1,
			shootingFT: 1,
			shootingLowPost: 1,
			shootingMidRange: 1,
			shootingThreePointer: 1,
			shotSelection: 1,
			usage: 1,
		});
		const fraction = perfect.total / (perfect.total + 4 * average.total);
		assert(fraction > 0.4);
		assert(fraction < 0.55);
	});

	test("when teams rarely shoot 3s, good shooters take more of them", () => {
		// How many more 3s does a good shooter take than a bad one?
		const getDifference = (threePointTendencyFactor: number) => {
			const typeFactors = getTypeFactors({
				...DEFAULTS,
				threePointTendencyFactor,
			});
			const [good, bad] = [0.8, 0.45].map(
				(shootingThreePointer) =>
					getShots({ shootingThreePointer }, typeFactors).fractions
						.threePointer!,
			);
			return good! / bad!;
		};
		assert(getDifference(0.3) > getDifference(1));
		assert(getDifference(1) > 1);
	});
});

describe("getShootingFoulFactor", () => {
	test("no player gets fouled on every miss", () => {
		const foulFactor = getShootingFoulFactor({ drawingFouls: 1 });
		for (const { probMissAndFoul } of Object.values(SHOT_TYPE_INFO)) {
			assert(foulFactor * probMissAndFoul < 0.8);
		}
	});
});

describe("getRelativeTypeFraction", () => {
	test("for an average player, settings don't matter", () => {
		for (const threePointTendencyFactor of [0, 0.3, 1, 2]) {
			const settings = { ...DEFAULTS, threePointTendencyFactor };
			const typeFactors = getTypeFactors(settings);
			const fractions = getFractions(settings);
			for (const [i, type] of SHOT_SELECTION_TYPES.entries()) {
				assert.approximately(
					getRelativeTypeFraction(fractions[type]!, type, typeFactors[i]!),
					DEFAULT_FRACTIONS[type],
					0.01,
				);
			}
		}
	});
});

describe("getPasserWeight", () => {
	const getIncrease = (passing: number) =>
		getPasserWeight(passing + 0.1, 1) / getPasserWeight(passing, 1);

	test("the best passers still get a lot more assists by improving", () => {
		assert(getIncrease(0.8) > getIncrease(0.5));
	});

	test("bad passers still get some assists", () => {
		assert(getPasserWeight(0, 1) / getPasserWeight(0.5, 1) > 0.2);
	});

	test("players who shoot a lot get more assists", () => {
		assert(getPasserWeight(0.5, 2) > getPasserWeight(0.5, 1));
	});
});
