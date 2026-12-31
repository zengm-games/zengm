import { helpers } from "../../../common/helpers.ts";
import type { RatingKey } from "../../../common/types.basketball.ts";

// Besides being used in the game, this file is also used by some scripts in the bbgm-rosters repo that make ratings for real players. Those run directly in Node, so don't import anything that only works in the game.

// Each rating's weight in ovr, and the typical value that's subtracted from it before weighting. These numbers are from analysis/game-sim-basketball/ovr.ts. Run it again after changing anything in the game sim that affects how valuable ratings are.
export const OVR_WEIGHTS: Record<RatingKey, { weight: number; mean: number }> =
	{
		hgt: { weight: 0.21, mean: 47 },
		stre: { weight: 0.192, mean: 52 },
		spd: { weight: 0.322, mean: 56 },
		jmp: { weight: 0.144, mean: 52 },
		endu: { weight: 0.012, mean: 46 },
		ins: { weight: 0.049, mean: 46 },
		dnk: { weight: 0.147, mean: 51 },
		ft: { weight: 0.066, mean: 51 },
		fg: { weight: 0.028, mean: 49 },
		tp: { weight: 0.152, mean: 49 },
		oiq: { weight: 0.112, mean: 48 },
		diq: { weight: 0.388, mean: 51 },
		drb: { weight: 0.232, mean: 55 },
		pss: { weight: 0.105, mean: 54 },
		reb: { weight: 0.121, mean: 51 },
	};

// Height matters a lot more for tall players, because one or two rim protectors are all a team needs. So this is added for every point of hgt above the cutoff.
export const OVR_TALL = { weight: 0.588, cutoff: 52 };

// ovr of a player who is at the mean of every rating
const INTERCEPT = 50.7;

const OVR_WEIGHTS_ENTRIES = helpers.entries(OVR_WEIGHTS);

/**
 * ovr before rounding and the limits of 0 and 100. This is useful because it's linear, except for hgt, which rarely changes.
 *
 * tp matters less when teams don't take a lot of 3s, and not at all with no 3 point line. The other weights are about the same in every league. threePointImportance is from 0 to 1, see getThreePointImportance.
 */
export const calcRawOvr = (
	ratings: Record<RatingKey, number>,
	threePointImportance: number,
) => {
	let r = INTERCEPT;
	for (const [key, { weight, mean }] of OVR_WEIGHTS_ENTRIES) {
		r +=
			(key === "tp" ? threePointImportance * weight : weight) *
			(ratings[key] - mean);
	}
	r += OVR_TALL.weight * Math.max(0, ratings.hgt - OVR_TALL.cutoff);

	return r;
};
