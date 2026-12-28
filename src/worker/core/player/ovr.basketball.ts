import type { RatingKey } from "../../../common/types.basketball.ts";
import { getThreePointImportance } from "../../util/getThreePointImportance.ts";
import { helpers } from "../../util/index.ts";

// Each rating's weight in ovr, and the typical value that's subtracted from it before weighting. These numbers are from analysis/game-sim-basketball/ovr.ts. Run it again after changing anything in the game sim that affects how valuable ratings are.
export const OVR_WEIGHTS: Record<RatingKey, { weight: number; mean: number }> =
	{
		hgt: { weight: 0.126, mean: 48 },
		stre: { weight: 0.191, mean: 53 },
		spd: { weight: 0.278, mean: 56 },
		jmp: { weight: 0.14, mean: 53 },
		endu: { weight: 0.039, mean: 47 },
		ins: { weight: 0.042, mean: 46 },
		dnk: { weight: 0.143, mean: 52 },
		ft: { weight: 0.056, mean: 49 },
		fg: { weight: 0.041, mean: 49 },
		tp: { weight: 0.119, mean: 49 },
		oiq: { weight: 0.11, mean: 50 },
		diq: { weight: 0.334, mean: 51 },
		drb: { weight: 0.207, mean: 55 },
		pss: { weight: 0.095, mean: 52 },
		reb: { weight: 0.104, mean: 53 },
	};

// Height matters a lot more for tall players, because one or two rim protectors are all a team needs. So this is added for every point of hgt above the cutoff.
export const OVR_TALL = { weight: 0.53, cutoff: 52 };

// ovr of a player who is at the mean of every rating
const INTERCEPT = 49.7;

const OVR_WEIGHTS_ENTRIES = helpers.entries(OVR_WEIGHTS);

// ovr before rounding and the limits of 0 and 100. This is useful because it's linear, except for hgt, which rarely changes.
export const getRawOvr = (ratings: Record<RatingKey, number>) => {
	// tp matters less when teams don't take a lot of 3s, and not at all with no 3 point line. The other weights are about the same in every league.
	const tpFactor = getThreePointImportance();

	let r = INTERCEPT;
	for (const [key, { weight, mean }] of OVR_WEIGHTS_ENTRIES) {
		r += (key === "tp" ? tpFactor * weight : weight) * (ratings[key] - mean);
	}
	r += OVR_TALL.weight * Math.max(0, ratings.hgt - OVR_TALL.cutoff);

	return r;
};

export const rawOvrToOvr = (r: number) => {
	return helpers.bound(Math.round(r), 0, 100);
};

const ovr = (ratings: Record<RatingKey, number>): number => {
	return rawOvrToOvr(getRawOvr(ratings));
};

export default ovr;
