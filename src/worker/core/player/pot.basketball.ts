import { getChangeDistribution } from "./developSeason.basketball.ts";
import {
	ratingKeysNotHgt,
	type RatingKeyNotHgt,
} from "./genRatingLuck.basketball.ts";
import { getThreePointImportance } from "../../util/getThreePointImportance.ts";
import { getRawOvr, rawOvrToOvr } from "./ovr.basketball.ts";
import { OVR_WEIGHTS } from "./ovrFormula.basketball.ts";
import type { RatingKey } from "../../../common/types.basketball.ts";

const MAX_AGE = 29;

const weights = {} as Record<RatingKeyNotHgt, number>;
for (const key of ratingKeysNotHgt) {
	weights[key] = OVR_WEIGHTS[key].weight;
}

// Cache for performance. This is only valid while tpFactor stays the same.
let changeDistributions: Record<
	number,
	ReturnType<typeof getChangeDistribution>
> = {};
let prevTpFactor = 1;

// How much does ovr change when a player turns this age? See getChangeDistribution.
export const getOvrChangeDistribution = (age: number) => {
	const tpFactor = getThreePointImportance();
	if (tpFactor !== prevTpFactor) {
		weights.tp = tpFactor * OVR_WEIGHTS.tp.weight;
		changeDistributions = {};
		prevTpFactor = tpFactor;
	}

	return (changeDistributions[age] ??= getChangeDistribution(age, weights));
};

/**
 * 75th percentile of a player's peak ovr up to age 29.
 *
 * Every year, ovr changes by an average amount plus luck. So for each future age, we know the average and variance of his ovr. It turns out that one standard deviation above average, at whatever age that's highest, is within about 0.3 of the 75th percentile you'd get from simulating many careers.
 *
 * This is calculated directly from the constants in developSeason.basketball.ts and ovr.basketball.ts, so nothing here needs to change when those do.
 *
 * @param realPlayer Only for real players with real player determinism. Every year, his ratings are a weighted average of normal progs and his real ratings.
 */
const pot = (
	ratings: Record<RatingKey, number>,
	age: number,
	realPlayer?: {
		determinism: number;
		getRatings: (age: number) => Record<RatingKey, number> | undefined;
	},
) => {
	let average = getRawOvr(ratings);
	let variance = 0;
	let peak = average;

	for (let futureAge = age + 1; futureAge <= MAX_AGE; futureAge++) {
		const change = getOvrChangeDistribution(futureAge);
		average += change.average;
		variance += change.variance;

		const realRatings = realPlayer?.getRatings(futureAge);
		if (realPlayer && realRatings) {
			const { determinism } = realPlayer;
			average =
				determinism * getRawOvr(realRatings) + (1 - determinism) * average;
			variance *= (1 - determinism) ** 2;
		}

		peak = Math.max(peak, average + Math.sqrt(variance));
	}

	return rawOvrToOvr(peak);
};

export default pot;
