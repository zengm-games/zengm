import ovrBasketball from "./ovr.basketball.ts";
import type { MinimalPlayerRatings } from "../../../common/types.ts";

const ovr = (ratings: MinimalPlayerRatings, pos?: string) => {
	return ovrBasketball(ratings as any);
};

export default ovr;
