import { PHASE } from "../../../common/constants.ts";
import { interpolate } from "../../../common/interpolate.ts";
import type { Team, TeamSeason } from "../../../common/types.ts";
import { g } from "../../util/index.ts";

/**
 * Does this team care more about developing its young players than about winning? Only for AI teams, because users can change playing time themselves.
 */
export const isDevelopingYoungPlayers = (
	t: { tid: number; strategy?: Team["strategy"] },
	teamSeason: Pick<TeamSeason, "won" | "lost">,
) => {
	const userControlled =
		g.get("userTids").includes(t.tid) && !g.get("spectator");

	return (
		!userControlled &&
		t.strategy === "rebuilding" &&
		teamSeason.won <= teamSeason.lost &&
		g.get("phase") !== PHASE.PLAYOFFS
	);
};

/**
 * ptModifier for players on those teams, which only basketball uses. In the NBA, rookies play 18% of the minutes on the worst teams and 5% on the best ones. Without this, they'd only play 9% on the worst teams.
 */
export const getDevelopmentPtModifier = (age: number) => {
	return interpolate([22, 25], [1.15, 1], age);
};
