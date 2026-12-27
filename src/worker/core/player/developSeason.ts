import developSeasonBaseball from "./developSeason.baseball.ts";
import developSeasonBasketball from "./developSeason.basketball.ts";
import developSeasonFootball from "./developSeason.football.ts";
import developSeasonHockey from "./developSeason.hockey.ts";
import type { MinimalPlayerRatings } from "../../../common/types.ts";
import { g, helpers } from "../../util/index.ts";
import { RATINGS } from "../../../common/constants.ts";
import loadDataBasketball from "../realRosters/loadData.basketball.ts";
import type { Ratings } from "../realRosters/loadData.basketball.ts";
import { limitRatingRandom } from "./limitRating.ts";
import { bySport } from "../../../common/sportFunctions.ts";

// Cache for performance
let groupedRatings: Record<string, Ratings> | undefined;

type RealPlayerDeterminismInfo = {
	determinism: number;
	getRatings: (age: number) => Ratings | undefined;
};

export const getRealPlayerDeterminismInfo = async (
	srID: string | undefined,
	forPot: boolean,
): Promise<RealPlayerDeterminismInfo | undefined> => {
	if (__SPORT !== "basketball" || !Object.hasOwn(g, "realPlayerDeterminism")) {
		return;
	}

	if (forPot && !g.get("rpdPot")) {
		return;
	}

	if (srID === undefined) {
		return;
	}

	const realPlayerDeterminism =
		helpers.bound(g.get("realPlayerDeterminism"), 0, 1) ** 2;
	if (realPlayerDeterminism === 0) {
		return;
	}

	const basketball = await loadDataBasketball();
	const bio = basketball.bios[srID];
	if (!bio) {
		return;
	}

	if (!groupedRatings) {
		groupedRatings = {};
		for (const row of basketball.ratings) {
			groupedRatings[`${row.slug}_${row.season}`] = row;
		}
	}

	const { bornYear } = bio;
	const ratingsBySeason = groupedRatings;

	return {
		determinism: realPlayerDeterminism,

		// Find real ratings with same age - can't just use season to look it up, because legends and random debut
		getRatings: (age) => ratingsBySeason[`${srID}_${bornYear + age}`],
	};
};

export const developSeason = async (
	ratings: MinimalPlayerRatings,
	age: number,
	srID: string | undefined,
	coachingLevel: number,
) => {
	bySport({
		baseball: developSeasonBaseball(ratings as any, age, coachingLevel),
		basketball: developSeasonBasketball(ratings as any, age, coachingLevel),
		football: developSeasonFootball(ratings as any, age, coachingLevel),
		hockey: developSeasonHockey(ratings as any, age, coachingLevel),
	});

	const info = await getRealPlayerDeterminismInfo(srID, false);
	const realRatings = info?.getRatings(age);
	if (info && realRatings) {
		for (const key of RATINGS) {
			(ratings as any)[key] = limitRatingRandom(
				info.determinism * (realRatings as any)[key] +
					(1 - info.determinism) * (ratings as any)[key],
			);
		}
	}
};
