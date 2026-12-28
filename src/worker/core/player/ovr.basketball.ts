import type { RatingKey } from "../../../common/types.basketball.ts";
import { getThreePointImportance } from "../../util/getThreePointImportance.ts";
import { helpers } from "../../util/index.ts";

// Each rating's weight in ovr, and the typical value that's subtracted from it before weighting. These numbers are from analysis/game-sim-basketball/ovr.ts. Run it again after changing anything in the game sim that affects how valuable ratings are.
export const OVR_WEIGHTS: Record<RatingKey, { weight: number; mean: number }> =
	{
		hgt: { weight: 0.116, mean: 48 },
		stre: { weight: 0.134, mean: 53 },
		spd: { weight: 0.307, mean: 55 },
		jmp: { weight: 0.144, mean: 53 },
		endu: { weight: 0.044, mean: 46 },
		ins: { weight: 0.047, mean: 47 },
		dnk: { weight: 0.145, mean: 52 },
		ft: { weight: 0.06, mean: 49 },
		fg: { weight: 0.033, mean: 49 },
		tp: { weight: 0.126, mean: 49 },
		oiq: { weight: 0.136, mean: 49 },
		diq: { weight: 0.349, mean: 51 },
		drb: { weight: 0.179, mean: 55 },
		pss: { weight: 0.09, mean: 52 },
		reb: { weight: 0.1, mean: 53 },
	};

// Height matters a lot more for tall players, because one or two rim protectors are all a team needs. So this is added for every point of hgt above the cutoff.
export const OVR_TALL = { weight: 0.546, cutoff: 52 };

// ovr of a player who is at the mean of every rating
const INTERCEPT = 49.3;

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
