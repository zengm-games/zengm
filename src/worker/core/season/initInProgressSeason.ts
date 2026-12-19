import { PHASE } from "../../../common/constants.ts";
import { isTradeDeadline } from "../../../common/specialGames.ts";
import { idb } from "../../db/index.ts";
import { g, helpers } from "../../util/index.ts";
import { league } from "../index.ts";
import addDaysToSchedule from "./addDaysToSchedule.ts";
import { addSpecialGames } from "./newSchedule.ts";
import { packSchedule } from "./packSchedule.ts";

/**
 * For a new league that starts with some of the regular season already played. The database already has the records, stats, and remaining games. This handles the other things that normally happen when the regular season starts or when games are played.
 */
export const initInProgressSeason = async () => {
	const teamSeasons = await idb.cache.teamSeasons.indexGetAll(
		"teamSeasonsBySeasonTid",
		[[g.get("season")], [g.get("season"), "Z"]],
	);

	// Assume teams had their current budget in the games already played, otherwise their levels would drop after the next game
	let numGamesPlayed = 0;
	for (const teamSeason of teamSeasons) {
		const gp = helpers.getTeamSeasonGp(teamSeason);
		numGamesPlayed += gp / 2;

		const t = await idb.cache.teams.get(teamSeason.tid);
		if (!t) {
			throw new Error("Invalid tid");
		}
		for (const key of helpers.keys(teamSeason.expenseLevels)) {
			teamSeason.expenseLevels[key] = gp * t.budget[key];
		}
		await idb.cache.teamSeasons.put(teamSeason);
	}

	const realSchedule = await idb.cache.schedule.getAll();
	const tids = packSchedule(
		realSchedule.map(({ homeTid, awayTid }) => [homeTid, awayTid]),
	);
	addSpecialGames(tids, numGamesPlayed);
	const schedule = addDaysToSchedule(
		tids.map(([homeTid, awayTid]) => ({ homeTid, awayTid })),
		undefined,
		realSchedule[0]?.day,
	);
	await idb.cache.schedule.clear();
	await idb.cache.schedule.addAll(schedule);

	const tradeDeadlinePassed =
		g.get("tradeDeadline") < 1 &&
		!schedule.some((game) => isTradeDeadline(game.homeTid, game.awayTid));
	if (tradeDeadlinePassed) {
		await league.setGameAttributes({ phase: PHASE.AFTER_TRADE_DEADLINE });
	}
};
