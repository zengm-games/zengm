import {
	REAL_DRAFT_RATINGS,
	REAL_PLAYERS_INFO,
} from "../../../common/constants.ts";
import { RATINGS } from "../../../common/constants.basketball.ts";
import type { RatingKey } from "../../../common/types.basketball.ts";
import type {
	RealDraftRatings,
	RealDraftRatingsSetting,
} from "../../../common/types.ts";
import { DEFAULT_LEVEL } from "../../../common/budgetLevels.ts";
import player from "../player/index.ts";
import { getAverageProgsBetween } from "../player/averageProgs.basketball.ts";
import { ratingKeysNotHgt } from "../player/genRatingLuck.basketball.ts";
import genRatings from "../player/genRatings.basketball.ts";
import ovr, { getRawOvr } from "../player/ovr.basketball.ts";
import potBasketball, {
	getOvrChangeDistribution,
} from "../player/pot.basketball.ts";
import type { Basketball } from "./loadData.basketball.ts";

/*
Run this script in the worker console in a random players league (30 teams) to get the data:

N = 1000;
sums = undefined;
for (let i = 0; i < N; i++) {
    console.log(i);
    const players = await bbgm.draft.genPlayersWithoutSaving(0, 34, []);
    const values = players.map(p => bbgm.player.valueCombineOvrPot(p.ratings[0].ovr, p.ratings[0].pot, -p.born.year)).sort((a, b) => b - a);
    if (sums === undefined) {
        sums = Array(values.length).fill(0);
    }
    for (let j = 0; j < sums.length; j++) {
        sums[j] += values[j] / N;
    }
}
console.log(`const VALUE_BY_PICK = ${JSON.stringify(sums.map(sum => helpers.localeParseFloat(sum.toFixed(1))).slice(0, 60))};\nconst VALUE_UNDRAFTED = ${sums[63].toFixed(1)};`);
*/
const VALUE_BY_PICK = [
	63.9, 60.5, 58.7, 57.3, 56.1, 55.2, 54.4, 53.7, 53.1, 52.5, 52, 51.5, 51,
	50.6, 50.1, 49.7, 49.3, 48.9, 48.6, 48.2, 47.9, 47.5, 47.2, 46.9, 46.5, 46.2,
	45.9, 45.6, 45.3, 45, 44.7, 44.5, 44.2, 43.9, 43.6, 43.3, 43, 42.8, 42.5,
	42.2, 41.9, 41.6, 41.3, 41.1, 40.8, 40.5, 40.2, 39.9, 39.6, 39.3, 38.9, 38.6,
	38.2, 37.9, 37.5, 37.2, 36.7, 36.3, 35.9, 35.4,
];
const VALUE_UNDRAFTED = 33.1;

/*
Like VALUE_BY_PICK, but pooling many draft classes together, so the top end includes players better than the best player in a typical draft class. Each row is [fraction of draft prospects who are better, value]. Run this script in the worker console in a random players league (30 teams) to get the data:

N = 5000;
values = [];
for (let i = 0; i < N; i++) {
    const players = await bbgm.draft.genPlayersWithoutSaving(0, 34, []);
    values.push(...players.map(p => bbgm.player.valueCombineOvrPot(p.ratings[0].ovr, p.ratings[0].pot, -p.born.year)));
}
values.sort((a, b) => b - a);
quantiles = [0.0001, 0.0002, 0.0003, 0.0005, 0.0007, 0.001, 0.0015, 0.002, 0.003, 0.005, 0.007, 0.01, 0.02, 0.03, 0.05, 0.07, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.93, 0.95, 0.97, 0.98, 0.99];
console.log(`const VALUE_BY_QUANTILE = ${JSON.stringify(quantiles.map(q => [q, helpers.localeParseFloat(values[Math.round(q * values.length) - 1].toFixed(1))]))};`);
*/
const VALUE_BY_QUANTILE: [number, number][] = [
	[0.0001, 76.7],
	[0.0002, 75.1],
	[0.0003, 73.9],
	[0.0005, 72.2],
	[0.0007, 71.2],
	[0.001, 70.2],
	[0.0015, 69.2],
	[0.002, 68.2],
	[0.003, 67.2],
	[0.005, 65.7],
	[0.007, 64.8],
	[0.01, 63.5],
	[0.02, 61.1],
	[0.03, 59.5],
	[0.05, 57.2],
	[0.07, 55.8],
	[0.1, 54.1],
	[0.15, 51.9],
	[0.2, 50.2],
	[0.25, 48.9],
	[0.3, 47.8],
	[0.35, 46.6],
	[0.4, 45.6],
	[0.45, 44.5],
	[0.5, 43.5],
	[0.55, 42.6],
	[0.6, 41.6],
	[0.65, 40.6],
	[0.7, 39.2],
	[0.75, 38.1],
	[0.8, 36.8],
	[0.85, 35.6],
	[0.9, 33.6],
	[0.93, 31.8],
	[0.95, 30.6],
	[0.97, 28.6],
	[0.98, 26.8],
	[0.99, 24.6],
];

/*
Average and standard deviation of the ovr of random draft prospects.

let ovrs = [];
for (let i = 0; i < 1000; i++) {
	const players = await draft.genPlayersWithoutSaving(g.get("season"), 1, []);
	ovrs.push(...players.map(p => p.ratings.at(-1).ovr));
}
const average = Math.sumPrecise(ovrs) / ovrs.length;
const sd = Math.sqrt(Math.sumPrecise(ovrs.map(ovr => (ovr - average) ** 2)) / ovrs.length);
console.log(`const PROSPECT_OVR = { average: ${average.toFixed(1)}, sd: ${sd.toFixed(1)} };`);
*/
const PROSPECT_OVR = { average: 39.3, sd: 8 };

// For the "career" setting, only seasons with ovr above this count towards a player's career value, so that hanging around the end of the bench for a long time doesn't count for much. About a fifth of real player seasons are below this, and most real free agents are too.
const REPLACEMENT_OVR = 43;

// For projecting the rest of the careers of active players, look at historical players with similar ovr at the same age. Only use seasons long enough ago that those players' careers are basically complete.
const MIN_YEARS_AGO_COMPARABLE = 15;
const MIN_NUM_COMPARABLES = 20;
const MAX_OVR_DIFF_COMPARABLE = 10;

const getValue = (ratings: Record<RatingKey, number>, age: number) => {
	return player.valueCombineOvrPot(
		ovr(ratings),
		potBasketball(ratings, age),
		age,
	);
};

// index is the 0-based position in a 30 team draft, and can be fractional
const getTargetValueFromIndex = (index: number) => {
	if (index >= VALUE_BY_PICK.length) {
		return VALUE_UNDRAFTED;
	}

	const remainder = index % 1;
	const lower = Math.floor(index);
	return (
		(1 - remainder) * VALUE_BY_PICK[lower]! +
		remainder * (VALUE_BY_PICK[lower + 1] ?? VALUE_UNDRAFTED)
	);
};

// quantile is the fraction of draft prospects who are better than this player
const getTargetValueFromQuantile = (quantile: number) => {
	const upperIndex = VALUE_BY_QUANTILE.findIndex((row) => row[0] >= quantile);
	if (upperIndex === 0) {
		return VALUE_BY_QUANTILE[0]![1];
	}
	if (upperIndex === -1) {
		return VALUE_BY_QUANTILE.at(-1)![1];
	}

	const [lowerQuantile, lowerValue] = VALUE_BY_QUANTILE[upperIndex - 1]!;
	const [upperQuantile, upperValue] = VALUE_BY_QUANTILE[upperIndex]!;
	const fraction = (quantile - lowerQuantile) / (upperQuantile - lowerQuantile);
	return (1 - fraction) * lowerValue + fraction * upperValue;
};

// Shift all ratings except hgt up or down until the player's value is as close as possible to targetValue
const adjustRatingsToTargetValue = (
	ratings: Record<RatingKey, number>,
	age: number,
	targetValue: number,
) => {
	let diff = targetValue - getValue(ratings, age);
	const direction = Math.sign(diff);

	while (true) {
		const prevRatings = { ...ratings };
		const prevDiff = diff;

		let changed = false;
		for (const rating of RATINGS) {
			if (rating !== "hgt") {
				const newRating = player.limitRating(ratings[rating] + direction);
				if (newRating !== ratings[rating]) {
					ratings[rating] = newRating;
					changed = true;
				}
			}
		}

		if (!changed) {
			// Every rating is already at its limit
			return;
		}

		diff = targetValue - getValue(ratings, age);

		if ((diff <= 0 && direction > 0) || (diff >= 0 && direction < 0)) {
			// Went past targetValue, so keep whichever of the last two steps was closer
			if (Math.abs(prevDiff) < Math.abs(diff)) {
				Object.assign(ratings, prevRatings);
			}
			return;
		}
	}
};

const getIndexFromDraftPosition = (draft: {
	round: number | undefined;
	pick: number | undefined;
}) => {
	// In theory this should change with draft class, but doesn't seem to matter too much
	const numTeams = 30;

	if (draft.round === undefined || draft.pick === undefined) {
		// Draft must not have happened yet
		return;
	}

	if (draft.round < 1 || draft.pick < 1) {
		return Infinity;
	}

	return (draft.round - 1) * numTeams + (draft.pick - 1);
};

type Season = {
	season: number;
	age: number;
	ovr: number;
};

type CareerScores = {
	peak: number;
	career: number;
};

const getCareerValue = (seasons: Season[]) =>
	Math.sumPrecise(seasons.map((row) => Math.max(0, row.ovr - REPLACEMENT_OVR)));

// Ratings from every season each player was in the league, excluding draft prospect ratings and seasons spent retired
const getSeasonsBySlug = (basketball: Basketball) => {
	const seasonsBySlug: Record<string, Season[]> = {};
	for (const row of basketball.ratings) {
		const bio = basketball.bios[row.slug];
		if (
			!bio ||
			row.season === bio.draftYear ||
			row.retiredUntil !== undefined
		) {
			continue;
		}

		const seasons = (seasonsBySlug[row.slug] ??= []);
		seasons.push({
			season: row.season,
			age: row.season - bio.bornYear,
			ovr: ovr(row),
		});
	}

	return seasonsBySlug;
};

const getCareerScoresBySlug = (basketball: Basketball) => {
	const maxSeason = REAL_PLAYERS_INFO!.MAX_SEASON;
	const seasonsBySlug = getSeasonsBySlug(basketball);

	// What happened in the rest of the career of each historical player after each season, indexed by age and ovr
	const comparables: Record<number, Record<number, CareerScores[]>> = {};
	for (const seasons of Object.values(seasonsBySlug)) {
		for (const [i, row] of seasons.entries()) {
			if (row.season > maxSeason - MIN_YEARS_AGO_COMPARABLE) {
				break;
			}

			const futureSeasons = seasons.slice(i + 1);
			const comparablesAge = (comparables[row.age] ??= {});
			const comparablesAgeOvr = (comparablesAge[row.ovr] ??= []);
			comparablesAgeOvr.push({
				peak: Math.max(0, ...futureSeasons.map((row) => row.ovr)),
				career: getCareerValue(futureSeasons),
			});
		}
	}

	const getComparables = (row: Season) => {
		const comparablesAge = comparables[row.age];
		if (!comparablesAge) {
			return [];
		}

		// Widen the range of ovr until there are enough comparable players
		const output = [...(comparablesAge[row.ovr] ?? [])];
		for (let ovrDiff = 1; ovrDiff <= MAX_OVR_DIFF_COMPARABLE; ovrDiff++) {
			if (output.length >= MIN_NUM_COMPARABLES) {
				break;
			}
			output.push(
				...(comparablesAge[row.ovr - ovrDiff] ?? []),
				...(comparablesAge[row.ovr + ovrDiff] ?? []),
			);
		}

		return output;
	};

	const careerScoresBySlug = new Map<string, CareerScores>();
	for (const [slug, seasons] of Object.entries(seasonsBySlug)) {
		let peak = Math.max(...seasons.map((row) => row.ovr));
		let career = getCareerValue(seasons);

		// Project the rest of the career for active players, based on what happened to historical players in similar situations
		const lastSeason = seasons.at(-1)!;
		if (lastSeason.season === maxSeason) {
			const futures = getComparables(lastSeason);
			if (futures.length > 0) {
				const observedPeak = peak;
				peak =
					Math.sumPrecise(
						futures.map((future) => Math.max(observedPeak, future.peak)),
					) / futures.length;
				career +=
					Math.sumPrecise(futures.map((future) => future.career)) /
					futures.length;
			}
		}

		careerScoresBySlug.set(slug, { peak, career });
	}

	return careerScoresBySlug;
};

// Rank every real player by their career score, and convert that to a quantile for getTargetValueFromQuantile, as if all real players were a sample from the same distribution as random draft prospects
const getQuantilesBySlug = (
	careerScoresBySlug: Map<string, CareerScores>,
	key: keyof CareerScores,
) => {
	const scores = [...careerScoresBySlug.values()]
		.map((careerScores) => careerScores[key])
		.sort((a, b) => b - a);

	// Players with the same score get the average of their ranks
	const ranksByScore = new Map<number, number>();
	let firstIndex = 0;
	for (const [i, score] of scores.entries()) {
		if (scores[i + 1] !== score) {
			ranksByScore.set(score, (firstIndex + i) / 2);
			firstIndex = i + 1;
		}
	}

	const quantilesBySlug = new Map<string, number>();
	for (const [slug, careerScores] of careerScoresBySlug) {
		const rank = ranksByScore.get(careerScores[key])!;

		// Middle of the range of quantiles this rank covers, so the best player is not treated as better than every possible draft prospect
		quantilesBySlug.set(slug, (rank + 0.5) / scores.length);
	}

	return quantilesBySlug;
};

const quantilesCache = new WeakMap<
	Basketball,
	Record<"peak" | "career", Map<string, number>>
>();
const getQuantileFromCareer = (
	basketball: Basketball,
	key: "peak" | "career",
	slug: string,
) => {
	let quantiles = quantilesCache.get(basketball);
	if (!quantiles) {
		const careerScoresBySlug = getCareerScoresBySlug(basketball);
		quantiles = {
			peak: getQuantilesBySlug(careerScoresBySlug, "peak"),
			career: getQuantilesBySlug(careerScoresBySlug, "career"),
		};
		quantilesCache.set(basketball, quantiles);
	}

	// undefined for players who have not played in the league yet, like future draft prospects
	return quantiles[key].get(slug);
};

// Normalized so the weights sum to 1
const getWeights = (realDraftRatings: RealDraftRatingsSetting) => {
	const weights: Record<RealDraftRatings, number> = {
		rookie: 0,
		draft: 0,
		peak: 0,
		career: 0,
		random: 0,
	};

	if (typeof realDraftRatings === "string") {
		weights[realDraftRatings] = 1;
		return weights;
	}

	const sum = Math.sumPrecise(Object.values(realDraftRatings));
	if (sum <= 0) {
		weights.rookie = 1;
		return weights;
	}

	for (const mode of REAL_DRAFT_RATINGS) {
		weights[mode] = realDraftRatings[mode] / sum;
	}
	return weights;
};

// Change all ratings except hgt by the same amount. This doesn't round or limit them.
const shiftRatings = (ratings: Record<RatingKey, number>, amount: number) => {
	const output = { ...ratings };
	for (const key of ratingKeysNotHgt) {
		output[key] += amount;
	}
	return output;
};

/**
 * How much of a player's ovr is probably from good (or bad) luck in his progs since the draft?
 *
 * A very good rookie was probably already a good prospect, and probably also got some luck after the draft. The more luck matters compared to how different prospects are, the more of it was luck.
 */
const getExpectedLuck = (
	ovrWithoutAverageProgs: number,
	ratingsAge: number,
	draftAge: number,
) => {
	let luckVariance = 0;
	for (let age = draftAge + 1; age <= ratingsAge; age++) {
		luckVariance += getOvrChangeDistribution(age).variance;
	}

	return (
		(luckVariance / (luckVariance + PROSPECT_OVR.sd ** 2)) *
		(ovrWithoutAverageProgs - PROSPECT_OVR.average)
	);
};

// Real ratings start with a player's first season in the league, which is after he already had some progs since the draft. So subtract the average progs for those ages, and the luck he probably had. Without the luck part, real draft classes would be too good, because they'd get new luck in this league on top of what they already had in real life.
const undoProgs = (
	ratings: Record<RatingKey, number>,
	ratingsAge: number,
	draftAge: number,
) => {
	if (ratingsAge <= draftAge) {
		// Happens for upcoming draft prospects, whose ratings are already from the draft
		return;
	}

	const withoutAverageProgs = { ...ratings };
	for (const key of ratingKeysNotHgt) {
		withoutAverageProgs[key] += getAverageProgsBetween(
			key,
			ratingsAge,
			draftAge,
		);
	}

	const rawOvr = getRawOvr(withoutAverageProgs);
	const ovrPerPoint = getRawOvr(shiftRatings(withoutAverageProgs, 1)) - rawOvr;
	const luck = getExpectedLuck(rawOvr, ratingsAge, draftAge);

	const atDraft = shiftRatings(withoutAverageProgs, -luck / ovrPerPoint);
	for (const key of ratingKeysNotHgt) {
		ratings[key] = player.limitRating(Math.round(atDraft[key]));
	}
};

/**
 * Change ratings from the player's first season (when he was ratingsAge) to what they should be at the draft (when he was draftAge).
 */
export const setDraftProspectRatings = ({
	basketball,
	draft,
	draftAge,
	ratings,
	ratingsAge,
	realDraftRatings,
	slug,
}: {
	basketball: Basketball;
	draft: {
		round: number | undefined;
		pick: number | undefined;
	};
	draftAge: number;
	ratings: Record<RatingKey, number>;
	ratingsAge: number;
	realDraftRatings: RealDraftRatingsSetting;
	slug: string;
}) => {
	undoProgs(ratings, ratingsAge, draftAge);

	const weights = getWeights(realDraftRatings);
	const rookieValue = getValue(ratings, draftAge);

	const getTargetValue = (mode: RealDraftRatings) => {
		if (mode === "random") {
			return getTargetValueFromQuantile(Math.random());
		}

		if (mode === "draft") {
			const index = getIndexFromDraftPosition(draft);
			if (index !== undefined) {
				return getTargetValueFromIndex(index);
			}
		} else if (mode === "peak" || mode === "career") {
			const quantile = getQuantileFromCareer(basketball, mode, slug);
			if (quantile !== undefined) {
				return getTargetValueFromQuantile(quantile);
			}
		}

		// For "rookie", and also when another mode has no data for this player, like the draft position of a future draft prospect
		return rookieValue;
	};

	let targetValue = 0;
	for (const mode of REAL_DRAFT_RATINGS) {
		if (weights[mode] > 0) {
			targetValue += weights[mode] * getTargetValue(mode);
		}
	}

	if (weights.random > 0) {
		// genRatings is just for the shape of the ratings. Its values are lower than real random draft prospects, which also get developed in genPlayersWithoutSaving, which is why the "random" target value comes from VALUE_BY_QUANTILE.
		const randomRatings = genRatings(0, DEFAULT_LEVEL, ratings.hgt).ratings;
		for (const rating of RATINGS) {
			if (rating !== "hgt") {
				ratings[rating] = Math.round(
					(1 - weights.random) * ratings[rating] +
						weights.random * randomRatings[rating],
				);
			}
		}
	}

	adjustRatingsToTargetValue(ratings, draftAge, targetValue);
};
