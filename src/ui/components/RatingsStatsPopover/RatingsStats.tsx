import RatingsStatsBasketball from "./RatingsStats.basketball.tsx";
import { useLocal } from "../../util/local.ts";

export const RatingsStats = (props: {
	ratings: any;
	stats: unknown;
	type?: "career" | "current" | "draft" | number;
}) => {
	const { challengeNoRatings } = useLocal(["challengeNoRatings"]);

	return RatingsStatsBasketball({
		...props,
		challengeNoRatings,
	});
};
