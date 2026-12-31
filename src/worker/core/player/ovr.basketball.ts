import { MAX_OVR, OVR_RESCALE_OFFSET } from "../../../common/constants.ts";
import type { PlayerRatings } from "../../../common/types.basketball.ts";

/** Convert a stored overall (rescaled scale, 20-99) back to the legacy 0-100 scale used by calibrated models. */
export const ovrToLegacy = (ovr: number) => ovr - OVR_RESCALE_OFFSET;

/** Convert a legacy 0-100 overall to the rescaled scale (shifted +20, capped at 99). */
export const legacyToOvr = (legacy: number) =>
	Math.min(MAX_OVR, Math.max(0, legacy) + OVR_RESCALE_OFFSET);

/**
 * Calculates the overall rating by averaging together all the other ratings.
 *
 * The weighted average below is calibrated on the legacy 0-100 scale. Its result is then
 * shifted by OVR_RESCALE_OFFSET (20) and capped at 99, so the best players sit near 99
 * like in NBA 2K while ranking and rating differences stay identical.
 *
 * @memberOf core.player
 * @param {Object.<string, number>} ratings Player's ratings object.
 * @return {number} Overall rating.
 */
const ovr = (ratings: PlayerRatings): number => {
	// See analysis/player-ovr-basketball
	const r =
		0.159 * (ratings.hgt - 47.5) +
		0.0777 * (ratings.stre - 50.2) +
		0.123 * (ratings.spd - 50.8) +
		0.051 * (ratings.jmp - 48.7) +
		0.0632 * (ratings.endu - 39.9) +
		0.0126 * (ratings.ins - 42.4) +
		0.0286 * (ratings.dnk - 49.5) +
		0.0202 * (ratings.ft - 47.0) +
		0.0726 * (ratings.tp - 47.1) +
		0.133 * (ratings.oiq - 46.8) +
		0.159 * (ratings.diq - 46.7) +
		0.059 * (ratings.drb - 54.8) +
		0.062 * (ratings.pss - 51.3) +
		0.01 * (ratings.fg - 47.0) +
		0.01 * (ratings.reb - 51.4) +
		48.5;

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
