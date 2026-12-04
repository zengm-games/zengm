import type { AllStars } from "../../../common/types.ts";

// The team with fewer players picks next, and team 0 picks first when they have the same number. Uses the stored teams, which can include players deleted since they were picked.
export const getNextDraftTeamIndex = (teams: AllStars["teams"]): 0 | 1 =>
	teams[0].length > teams[1].length ? 1 : 0;
