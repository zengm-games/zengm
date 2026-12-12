import { TEAM_OVR_RANK_KEYS } from "../../../common/constants.ts";
import { OVR_WEIGHTS } from "../player/ovr.basketball.ts";
import ovr from "./ovr.ts";
import type { RatingKey } from "../../../common/types.basketball.ts";

type Player = Parameters<typeof ovr>[0][number];
type Options = Pick<
	NonNullable<Parameters<typeof ovr>[1]>,
	"accountForInjuredPlayers" | "depth" | "playoffs"
>;

// The part of a team's ovr coming from each of TEAM_OVR_RANK_KEYS, in the units of team ovr before scaling (predicted MOV), so they can be compared across keys. Each includes a constant that's the same for every team, so they're only meaningful relative to other teams.
export const getOvrsByRankKey = (players: Player[], options: Options) => {
	const ovrs: Record<string, number> = {};
	for (const key of TEAM_OVR_RANK_KEYS) {
		if (__SPORT === "basketball") {
			// Team ovr is a weighted sum of player ovrs, so weighting this rating by its weight in player ovr gives its part of team ovr. Approximate, because player ovr has a non-linear fudge factor.
			ovrs[key] =
				OVR_WEIGHTS[key as RatingKey].weight *
				ovr(players, { ...options, rating: key });
		} else {
			ovrs[key] = ovr(players, { ...options, onlyPos: key });
		}
	}
	return ovrs;
};

// Highest value gets rank 1, and tied values share a rank
export const valuesToRanks = (values: number[]) => {
	const sorted = values.toSorted((a, b) => b - a);
	return values.map((value) => sorted.indexOf(value) + 1);
};
