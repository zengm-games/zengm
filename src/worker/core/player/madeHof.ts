import madeHofBasketball from "./madeHof.basketball.ts";
import type { PlayerWithoutKey } from "../../../common/types.ts";

const madeHof = (p: PlayerWithoutKey): boolean => {
	return madeHofBasketball(p);
};

export default madeHof;
