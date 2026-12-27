import type { RatingKey } from "../../../common/types.basketball.ts";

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

// ovr before the fudge factor and rounding. This is useful because it's linear.
export const getRawOvr = (ratings: Record<RatingKey, number>) => {
	let r = 0;
	for (const [key, { weight, mean }] of OVR_WEIGHTS_ENTRIES) {
		r += weight * (ratings[key] - mean);
	}
	r += 48.5;

	return r;
};

export const rawOvrToOvr = (r: number) => {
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

	const val = Math.round(r + fudgeFactor);

	if (val > 100) {
		return 100;
	}
	if (val < 0) {
		return 0;
	}

	return val;
};

const ovr = (ratings: Record<RatingKey, number>): number => {
	return rawOvrToOvr(getRawOvr(ratings));
};

export default ovr;
