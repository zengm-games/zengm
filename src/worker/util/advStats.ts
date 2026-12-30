import { registerGlobal } from "../../common/registerGlobal.ts";
import advStatsBasketball from "./advStats.basketball.ts";

export const advStats = () => {
	return advStatsBasketball();
};

registerGlobal({ advStats });
