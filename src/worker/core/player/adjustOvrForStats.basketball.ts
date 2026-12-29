import type { PlayerWithoutKey } from "../../../common/types.ts";

// A typical player's PER is PER_SLOPE * ovr + PER_INTERCEPT, for ovr on the same scale as in value.ts. These numbers come from analysis/game-sim-basketball/value.ts.
const PER_SLOPE = 0.341;
const PER_INTERCEPT = -3.81;

// PER says very little about how good a player is that ovr doesn't, so don't count it too much
const STATS_WEIGHT = 0.12;

// With fewer minutes than this, PER counts less
const ENOUGH_MINUTES = 2000;

/**
 * Players with better stats than what's typical for their ovr are worth a bit more, and the other way around. This uses the most recent season, or the last two if he didn't play enough.
 */
export const adjustOvrForStatsBasketball = (
	ovr: number,
	stats: PlayerWithoutKey["stats"],
) => {
	const rows = stats.filter((row) => !row.playoffs);
	const numRows = (rows.at(-1)?.min ?? 0) >= ENOUGH_MINUTES ? 1 : 2;

	let minutes = 0;
	let sum = 0;
	for (const { min, per } of rows.slice(-numRows)) {
		// PER may be undefined for exhibition game players from old historical seasons
		if (min !== undefined && per !== undefined) {
			minutes += min;
			sum += min * per;
		}
	}
	if (minutes === 0) {
		return ovr;
	}

	const typicalOvr = (sum / minutes - PER_INTERCEPT) / PER_SLOPE;
	const weight = STATS_WEIGHT * Math.min(1, minutes / ENOUGH_MINUTES);
	return (1 - weight) * ovr + weight * typicalOvr;
};
