import { WEBSITE_ROOT } from "../../../common/constants.ts";
import type { Conditions } from "../../../common/types.ts";
import { helpers, logEvent } from "../../util/index.ts";
import { getRealSchedule } from "./getRealSchedule.football.ts";
import { getSpecialGames } from "./getSpecialGames.ts";
import newScheduleGood from "./newScheduleGood.ts";

type ScheduleTeam = {
	seasonAttrs: {
		cid: number;
		did: number;
	};
	tid: number;
};

// Adds the trade deadline and All-Star Game to the regular season matchups, in place. If some games were already played, then tids is just the remaining games, and special games that would have happened already are left out.
export const addSpecialGames = (
	tids: [number, number][],
	numGamesPlayed = 0,
) => {
	for (const specialGame of getSpecialGames()) {
		const ind =
			Math.round(specialGame.fraction * (numGamesPlayed + tids.length)) -
			numGamesPlayed;
		if (ind >= 0) {
			tids.splice(ind, 0, [...specialGame.tids]);
		}
	}
};

/**
 * The full regular season schedule as [homeTid, awayTid], including special games like the trade deadline and All-Star Game. warning is set if the schedule settings couldn't be met.
 */
export const genSchedule = (
	teams: ScheduleTeam[],
): { tids: [number, number][]; warning?: string } => {
	if (__SPORT === "football") {
		// Already includes special games, placed between days
		const tids = getRealSchedule(teams);
		if (tids) {
			return { tids };
		}
	}

	const { tids, warning } = newScheduleGood(teams);
	addSpecialGames(tids);
	return { tids, warning };
};

const newSchedule = (teams: ScheduleTeam[], conditions?: Conditions) => {
	const { tids, warning } = genSchedule(teams);

	if (warning !== undefined) {
		// console.log(g.get("season"), warning);
		logEvent(
			{
				type: "info",
				text: `Your <a href="${helpers.leagueUrl([
					"settings",
				])}">schedule settings (# Games, # Division Games, and # Conference Games)</a> combined with your teams/divs/confs cannot be handled by the schedule generator, so instead it will generate round robin matchups between all your teams. Message from the schedule generator: "${warning}" <a href="https://${WEBSITE_ROOT}/manual/customization/schedule-settings/" target="_blank">More details.</a>`,
				saveToDb: false,
			},
			conditions,
		);
	}

	return tids;
};

export default newSchedule;
