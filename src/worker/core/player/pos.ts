import posBasketball from "./pos.basketball.ts";
import type { MinimalPlayerRatings } from "../../../common/types.ts";

const pos = (ratings: MinimalPlayerRatings) => {
	return posBasketball(ratings as any);
};

export default pos;
