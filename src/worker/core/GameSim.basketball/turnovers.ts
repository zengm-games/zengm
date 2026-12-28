import { helpers } from "../../util/index.ts";
import {
	SHOT_SELECTION_TYPES,
	type ShotSelectionType,
} from "./shotSelection.ts";

// How risky is it to get the ball in position for each type of shot? Driving to the basket and posting up means dribbling in traffic, but spotting up for a 3 is safe. These are from comparing turnovers and shots of NBA players since 1998, and they're about the same in every era.
const SHOT_RISK: Record<ShotSelectionType, number> = {
	atRim: 1,
	lowPost: 0.7,
	midRange: 0.25,
	threePointer: 0.25,
};

// What fraction of turnovers happen when trying to set up a teammate, rather than when trying to score?
const PASSING_FRACTION = 0.7;

// How much does being careless matter, compared to what he does with the ball?
const CARELESS_POWER = 1.5;

type TurnoverPlayer = {
	// Relative probability of getting an assist, from getPasserWeight
	passerWeight: number;

	// Relative probability of taking each of SHOT_SELECTION_TYPES
	shotWeights: number[];

	// Turnovers composite rating
	turnovers: number;
};

/**
 * Relative probability of each player on the court being the one who commits a turnover. That's how often he does something risky with the ball, times how careless he is.
 */
export const getTurnoverWeights = (players: TurnoverPlayer[]) => {
	const scorerWeights = players.map(({ shotWeights }) =>
		helpers.sum(
			shotWeights.map(
				(weight, i) => weight * SHOT_RISK[SHOT_SELECTION_TYPES[i]!],
			),
		),
	);
	const scorerSum = helpers.sum(scorerWeights);
	const passerSum = helpers.sum(players.map((p) => p.passerWeight));

	return players.map(({ passerWeight, turnovers }, i) => {
		const risk =
			(PASSING_FRACTION * passerWeight) / passerSum +
			((1 - PASSING_FRACTION) * scorerWeights[i]!) / scorerSum;

		return risk * turnovers ** CARELESS_POWER;
	});
};
