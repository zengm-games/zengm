import type { RatingKey } from "../../../common/types.basketball.ts";
import { getThreePointImportance } from "../../util/getThreePointImportance.ts";
import { helpers } from "../../util/index.ts";
import { calcRawOvr } from "./ovrFormula.basketball.ts";

// ovr before rounding and the limits of 0 and 100, with the settings of this league
export const getRawOvr = (ratings: Record<RatingKey, number>) =>
	calcRawOvr(ratings, getThreePointImportance());

export const rawOvrToOvr = (r: number) => {
	return helpers.bound(Math.round(r), 0, 100);
};

const ovr = (ratings: Record<RatingKey, number>): number => {
	return rawOvrToOvr(getRawOvr(ratings));
};

export default ovr;
