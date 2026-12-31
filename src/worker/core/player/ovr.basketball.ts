import { MAX_OVR, OVR_RESCALE_OFFSET } from "../../../common/constants.ts";
import type { RatingKey } from "../../../common/types.basketball.ts";

/** Convert a stored overall (rescaled scale, 20-99) back to the legacy 0-100 scale used by calibrated models. */
export const ovrToLegacy = (ovr: number) => ovr - OVR_RESCALE_OFFSET;

/** Convert a legacy 0-100 overall to the rescaled scale (shifted +20, capped at 99). */
export const legacyToOvr = (legacy: number) =>
	Math.min(MAX_OVR, Math.max(0, legacy) + OVR_RESCALE_OFFSET);

// See analysis/player-ovr-basketball. Each rating's weight in ovr, and the typical value that's subtracted from it before weighting. Kept in this order so the sum in ovr is the same as when it was written out, including floating point rounding.
export const OVR_WEIGHTS: Record<RatingKey, { weight: number; mean: number }> =
	{
		hgt: { weight: 0.159, mean: 47.5 },
		stre: { weight: 0.0777, mean: 50.2 },
		spd: { weight: 0.123, mean: 50.8 },
		jmp: { weight: 0.051, mean: 48.7 },
		endu: { weight: 0.0632, mean: 39.9 },
		ins: { weight: 0.0126, mean: 42.4 },
		dnk: { weight: 0.0286, mean: 49.5 },
		ft: { weight: 0.0202, mean: 47.0 },
		tp: { weight: 0.0726, mean: 47.1 },
		oiq: { weight: 0.133, mean: 46.8 },
		diq: { weight: 0.159, mean: 46.7 },
		drb: { weight: 0.059, mean: 54.8 },
		pss: { weight: 0.062, mean: 51.3 },
		fg: { weight: 0.01, mean: 47.0 },
		reb: { weight: 0.01, mean: 51.4 },
	};

const OVR_WEIGHTS_ENTRIES = Object.entries(OVR_WEIGHTS) as [
	RatingKey,
	{ weight: number; mean: number },
][];

/**
 * Calculates the overall rating by averaging together all the other ratings.
 *
 * The weighted average below is calibrated on the legacy 0-100 scale. Its result is then
 * shifted by OVR_RESCALE_OFFSET (20) and capped at 99, so the best players sit near 99
 * like in NBA 2K while ranking and rating differences stay identical.
 */
const ovr = (ratings: Record<RatingKey, number>): number => {
	let r = 0;
	for (const [key, { weight, mean }] of OVR_WEIGHTS_ENTRIES) {
		r += weight * (ratings[key] - mean);
	}
	r += 48.5;

	// Fudge factor to keep ovr ratings the same as they used to be (back before 2018 ratings rescaling)
	// +8 at 68
	// +4 at 50
	// -5 at 42
	// -10 at 31
	let fudgeFactor = 0;
	if (r >= 68) {
		fudgeFactor = 8;
	} else if (r >= 50) {
		fudgeFactor = 4 + (r - 50) * (4 / 18);
	} else if (r >= 42) {
		fudgeFactor = -5 + (r - 42) * (9 / 8);
	} else if (r >= 31) {
		fudgeFactor = -5 - (42 - r) * (5 / 11);
	} else {
		fudgeFactor = -10;
	}

	return legacyToOvr(Math.round(r + fudgeFactor));
};

export default ovr;
