import { TEAM_OVR_RANK_KEYS } from "../../../common/constants.ts";
import { getThreePointImportance } from "../../util/getThreePointImportance.ts";
import { OVR_TALL, OVR_WEIGHTS } from "../player/ovrFormula.basketball.ts";
import ovr from "./ovr.ts";
import type { RatingKey } from "../../../common/types.basketball.ts";

type Player = Parameters<typeof ovr>[0][number];
type Options = Pick<
	NonNullable<Parameters<typeof ovr>[1]>,
	"accountForInjuredPlayers" | "playoffs"
>;

// The part of a team's ovr coming from each of TEAM_OVR_RANK_KEYS, in the units of team ovr before scaling (predicted MOV), so they can be compared across keys. Each includes a constant that's the same for every team, so they're only meaningful relative to other teams.
export const getOvrsByRankKey = (players: Player[], options: Options) => {
	const ovrs: Record<string, number> = {};
	for (const key of TEAM_OVR_RANK_KEYS) {
		ovrs[key] =
			getRankKeyWeight(key) *
			ovr(
				players,
				__SPORT === "basketball"
					? { ...options, rating: key }
					: { ...options, onlyPos: key },
			);
	}
	return ovrs;
};

// Converts team ovr computed from one of TEAM_OVR_RANK_KEYS to its part of team ovr. In basketball, team ovr is a weighted sum of player ovrs, so weighting a rating by its weight in player ovr gives its part of team ovr. Approximate, because hgt matters more for tall players. Positions are already parts of team ovr.
export const getRankKeyWeight = (key: string) => {
	if (__SPORT !== "basketball") {
		return 1;
	}

	const { weight } = OVR_WEIGHTS[key as RatingKey];

	if (key === "hgt") {
		// About half of the players on a normal team are tall enough for hgt to count extra
		return weight + OVR_TALL.weight / 2;
	}
	if (key === "tp") {
		return getThreePointImportance() * weight;
	}
	return weight;
};

// Highest value gets rank 1, and tied values share a rank
export const valuesToRanks = (values: number[]) => {
	const sorted = values.toSorted((a, b) => b - a);
	return values.map((value) => sorted.indexOf(value) + 1);
};
