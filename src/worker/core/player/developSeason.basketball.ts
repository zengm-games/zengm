import { interpolate } from "../../../common/interpolate.ts";
import { getAverageProg } from "./averageProgs.basketball.ts";
import genRatingLuck, {
	getRatingLuckVariance,
	ratingKeysNotHgt,
	type RatingKeyNotHgt,
} from "./genRatingLuck.basketball.ts";
import { limitRatingRandom } from "./limitRating.ts";
import type { PlayerRatings } from "../../../common/types.basketball.ts";
import { coachingEffect } from "../../../common/budgetLevels.ts";

/**
 * Standard deviation of the change in each rating. Young players are less predictable.
 */
const LUCK_AGES = [20, 35];
const LUCK = [2.6, 1.85];

// How much ratings change together. See genRatingLuck
const OVERALL_CORRELATION = 0.2;
const GROUP_CORRELATION = 0.55;

/**
 * For a weighted sum of ratings (like ovr), get the average and variance of its change for a player turning this age. This is developSeason without height growth and coaching, which don't matter much.
 */
export const getChangeDistribution = (
	age: number,
	weights: Record<RatingKeyNotHgt, number>,
) => {
	let average = 0;
	for (const key of ratingKeysNotHgt) {
		average += weights[key] * getAverageProg(key, age);
	}

	const variance =
		interpolate(LUCK_AGES, LUCK, age) ** 2 *
		getRatingLuckVariance(OVERALL_CORRELATION, GROUP_CORRELATION, weights);

	return { average, variance };
};

/**
 * Every year, each rating changes by an average amount that depends on age, plus luck. All changes are permanent. A player who gets lucky one year is not any more or less likely to get lucky again next year, same as in real life.
 */
const developSeason = (
	ratings: PlayerRatings,
	age: number,
	coachingLevel: number,
) => {
	// In young players, height can sometimes increase
	if (age <= 21) {
		const heightRand = Math.random();

		if (heightRand > 0.99 && age <= 20 && ratings.hgt <= 99) {
			ratings.hgt += 1;
		}

		if (heightRand > 0.999 && ratings.hgt <= 99) {
			ratings.hgt += 1;
		}
	}

	const effect = coachingEffect(coachingLevel);
	const luckScale = interpolate(LUCK_AGES, LUCK, age);
	const luck = genRatingLuck(OVERALL_CORRELATION, GROUP_CORRELATION);

	for (const key of ratingKeysNotHgt) {
		let change = getAverageProg(key, age) + luckScale * luck[key];
		change *= 1 + (change > 0 ? 1 : -1) * effect;

		// Always rounding down would be an extra decline of 0.5 every year
		ratings[key] = limitRatingRandom(ratings[key] + change);
	}
};

export default developSeason;
