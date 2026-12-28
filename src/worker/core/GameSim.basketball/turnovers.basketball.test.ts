import { assert, describe, test } from "vitest";
import {
	SHOT_SELECTION_TYPES,
	type ShotSelectionType,
} from "./shotSelection.ts";
import { getTurnoverWeights } from "./turnovers.ts";

const getShotWeights = (
	extraShots: Partial<Record<ShotSelectionType, number>>,
) => SHOT_SELECTION_TYPES.map((type) => 1 + (extraShots[type] ?? 0));

describe("getTurnoverWeights", () => {
	const average = {
		passerWeight: 1,
		shotWeights: getShotWeights({}),
		turnovers: 0.5,
	};

	test("players who pass or shoot a lot turn it over more", () => {
		const [player, passer, shooter] = getTurnoverWeights([
			average,
			{ ...average, passerWeight: 2 },
			{ ...average, shotWeights: average.shotWeights.map((w) => 2 * w) },
		]);
		assert(passer! > player!);
		assert(shooter! > player!);
	});

	test("getting inside is riskier than spotting up for a 3", () => {
		const [threes, post, rim] = getTurnoverWeights([
			{ ...average, shotWeights: getShotWeights({ threePointer: 2 }) },
			{ ...average, shotWeights: getShotWeights({ lowPost: 2 }) },
			{ ...average, shotWeights: getShotWeights({ atRim: 2 }) },
		]);
		assert(post! > threes!);
		assert(rim! > post!);
	});

	test("careless players turn it over more", () => {
		const [player, careless, careful] = getTurnoverWeights([
			average,
			{ ...average, turnovers: 0.8 },
			{ ...average, turnovers: 0.2 },
		]);
		assert(careless! > player!);
		assert(careful! < player!);
		assert(careful! > 0);
	});
});
