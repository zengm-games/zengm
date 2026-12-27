import genRatingLuck, {
	getRatingLuckVariance,
	ratingKeysNotHgt,
	type RatingKeyNotHgt,
} from "./genRatingLuck.basketball.ts";
import { limitRatingRandom } from "./limitRating.ts";
import type { PlayerRatings } from "../../../common/types.basketball.ts";
import { coachingEffect } from "../../../common/budgetLevels.ts";

/**
 * Average change in each rating for a player turning this age. In between, it's interpolated.
 *
 * Athletic ability peaks first, and skills hold up the longest, so different types of players age differently.
 */
const AGES = [20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 42];
const AVERAGE_CHANGE: Record<RatingKeyNotHgt, number[]> = {
	stre: [2.3, 1.4, 0.6, 0.2, -0.2, -0.7, -1, -1.4, -1.8, -2.3, -3.5],
	spd: [1.1, 0.4, -0.2, -0.6, -1.1, -1.4, -1.9, -2.3, -2.7, -3.1, -4.5],
	jmp: [1, 0.2, -0.4, -0.8, -1.4, -1.9, -2.3, -2.9, -3.3, -3.8, -5.5],
	endu: [2.7, 1.6, 0.5, -0.2, -0.8, -1.2, -1.7, -2.2, -2.7, -3.3, -4.5],
	ins: [2.3, 1.5, 0.7, 0.2, -0.2, -0.4, -0.7, -1, -1.3, -1.7, -2.5],
	dnk: [1.4, 0.6, 0, -0.2, -0.7, -1, -1.2, -1.7, -2.1, -2.5, -3.5],
	ft: [1.7, 1.1, 0.6, 0.2, 0, -0.2, -0.2, -0.4, -0.6, -0.8, -1.5],
	fg: [2.1, 1.4, 0.7, 0.2, 0, -0.2, -0.5, -0.8, -1.1, -1.4, -2.5],
	tp: [2.3, 1.5, 0.8, 0.3, 0, -0.2, -0.5, -0.8, -1.1, -1.4, -2.5],
	oiq: [3.1, 2.2, 1.1, 0.6, 0, -0.2, -0.5, -0.7, -1, -1.3, -2.5],
	diq: [3.1, 2.2, 1.1, 0.5, 0, -0.4, -0.8, -1.2, -1.6, -2, -3],
	drb: [1.7, 1, 0.3, 0, -0.3, -0.6, -0.8, -1.1, -1.4, -1.7, -2.5],
	pss: [1.9, 1.2, 0.6, 0.2, -0.1, -0.3, -0.6, -0.9, -1.2, -1.5, -2.5],
	reb: [1.6, 0.9, 0.2, 0, -0.3, -0.6, -0.8, -1.1, -1.4, -1.7, -2.5],
};

/**
 * Standard deviation of the change in each rating. Young players are less predictable.
 */
const LUCK_AGES = [20, 35];
const LUCK = [2.4, 1.8];

// How much ratings change together. See genRatingLuck
const OVERALL_CORRELATION = 0.2;
const GROUP_CORRELATION = 0.55;

const interpolate = (xs: number[], ys: number[], x: number) => {
	if (x <= xs[0]!) {
		return ys[0]!;
	}

	for (let i = 1; i < xs.length; i++) {
		if (x <= xs[i]!) {
			const fraction = (x - xs[i - 1]!) / (xs[i]! - xs[i - 1]!);
			return (1 - fraction) * ys[i - 1]! + fraction * ys[i]!;
		}
	}

	return ys.at(-1)!;
};

/**
 * For a weighted sum of ratings (like ovr), get the average and variance of its change for a player turning this age. This is developSeason without height growth and coaching, which don't matter much.
 */
export const getChangeDistribution = (
	age: number,
	weights: Record<RatingKeyNotHgt, number>,
) => {
	let average = 0;
	for (const key of ratingKeysNotHgt) {
		average += weights[key] * interpolate(AGES, AVERAGE_CHANGE[key], age);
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
		let change =
			interpolate(AGES, AVERAGE_CHANGE[key], age) + luckScale * luck[key];
		change *= 1 + (change > 0 ? 1 : -1) * effect;

		// Always rounding down would be an extra decline of 0.5 every year
		ratings[key] = limitRatingRandom(ratings[key] + change);
	}
};

export default developSeason;
