import type { RatingKey } from "../../../common/types.basketball.ts";
import { realGauss } from "../../../common/random.ts";

export type RatingKeyNotHgt = Exclude<RatingKey, "hgt">;

const RATING_GROUPS = {
	athleticism: ["stre", "spd", "jmp", "endu"],
	inside: ["ins", "dnk"],
	shooting: ["ft", "fg", "tp"],
	ballSkills: ["drb", "pss"],

	// Not in ballSkills, because good passers in the NBA aren't more efficient scorers than others of the same height. And all 3 of these matter for assists, so the best passers would get too many.
	offensiveInstincts: ["oiq"],
	defense: ["diq"],

	// Not in defense, because the best rebounders in the NBA are often not that good at anything else. Otherwise too many of them would be stars who play a lot.
	rebounding: ["reb"],
} satisfies Record<string, RatingKeyNotHgt[]>;

const groups = Object.values(RATING_GROUPS);

export const ratingKeysNotHgt: RatingKeyNotHgt[] = groups.flat();

/**
 * Generate random numbers for each rating, used for both draft prospects and progs. Each one by itself is from a normal distribution with an average of 0 and a standard deviation of 1. But they are correlated, so if one rating is unusually high, the others usually are too, especially related ratings like ft/fg/tp.
 *
 * @param overall Correlation of ratings in different groups, 0 to 1.
 * @param group Correlation of ratings in the same group, 0 to 1. Must be at least as high as overall.
 * @param overallNumber The random number that all ratings share. If it's not from a normal distribution, it still needs an average of 0 and a standard deviation of 1.
 */
const genRatingLuck = (
	overall: number,
	group: number,
	overallNumber: number = realGauss(),
) => {
	const overallWeight = Math.sqrt(overall);
	const groupWeight = Math.sqrt(group - overall);
	const ratingWeight = Math.sqrt(1 - group);

	const overallLuck = overallWeight * overallNumber;

	const output = {} as Record<RatingKeyNotHgt, number>;
	for (const keys of groups) {
		const groupLuck = overallLuck + groupWeight * realGauss();
		for (const key of keys) {
			output[key] = groupLuck + ratingWeight * realGauss();
		}
	}

	return output;
};

/**
 * If you multiply each rating's number from genRatingLuck by a weight and add them all up, this is the variance.
 */
export const getRatingLuckVariance = (
	overall: number,
	group: number,
	weights: Record<RatingKeyNotHgt, number>,
) => {
	let sum = 0;
	let sumSquaredGroups = 0;
	let sumSquaredRatings = 0;
	for (const keys of groups) {
		let groupSum = 0;
		for (const key of keys) {
			groupSum += weights[key];
			sumSquaredRatings += weights[key] ** 2;
		}
		sum += groupSum;
		sumSquaredGroups += groupSum ** 2;
	}

	return (
		overall * sum ** 2 +
		(group - overall) * sumSquaredGroups +
		(1 - group) * sumSquaredRatings
	);
};

export default genRatingLuck;
