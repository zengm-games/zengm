import { g, helpers } from "../util/index.ts";
import { defineView } from "../util/defineView.ts";
import {
	averageTeamStats,
	defaultTeamOpponent,
	getSeasonsWithGames,
	getStats,
	ignoreStats,
} from "./teamStats.ts";
import { TEAM_STATS_TABLES } from "../../common/constants.ts";
import { season } from "../core/index.ts";
import type { RouteParams } from "../../ui/router/types.ts";
import {
	validateOption,
	validatePlayoffs,
	validateTeam,
} from "../util/processInputs.ts";
import { dropdownKeys } from "../../common/dropdownKeys.ts";

const processInputs = (params: RouteParams<"leagueStats">) => {
	return {
		team: validateTeam(params.team, ["all"]),
		teamOpponent: validateOption(
			params.teamOpponent,
			dropdownKeys.teamAdvanced,
			defaultTeamOpponent,
		),
		playoffs: validatePlayoffs(params.playoffs),
	};
};

export default defineView({
	id: "leagueStats",
	processInputs,
	load: async ({ inputs, updateEvents, prevInputs }) => {
		if (
			updateEvents.has("firstRun") ||
			updateEvents.has("gameSim") ||
			inputs.team !== prevInputs?.team ||
			inputs.playoffs !== prevInputs?.playoffs ||
			inputs.teamOpponent !== prevInputs?.teamOpponent
		) {
			const statsTable = TEAM_STATS_TABLES[inputs.teamOpponent];

			// TEMP DISABLE WITH ESLINT 9 UPGRADE eslint-disable-next-line @typescript-eslint/strict-boolean-expressions
			if (!statsTable) {
				throw new Error(`Invalid statType: "${inputs.teamOpponent}"`);
			}

			let ties = false;
			let otl = false;

			let stats: string[] = [];

			const pointsFormula = g.get("pointsFormula");
			const usePts = pointsFormula !== "";

			const seasons = [];
			for (const season of getSeasonsWithGames(
				inputs.playoffs === "playoffs",
			)) {
				// Get all team stats for this season
				// Would be nice to do all seasons in one call....
				const output = await getStats({
					season,
					playoffs: inputs.playoffs === "playoffs",
					statsTable,
					usePts,
					tid: typeof inputs.team === "number" ? inputs.team : undefined,
					noDynamicAvgAge: true,
				});
				stats = output.stats;
				const output2 = averageTeamStats(output, {
					otl,
					ties,
					tid: typeof inputs.team === "number" ? inputs.team : undefined,
				});
				otl = output2.otl;
				ties = output2.ties;

				if (output2.row) {
					seasons.push({
						season,
						numTeams: output.teams.length,
						stats: output2.row,
					});
				}
			}

			const lengthBefore = stats.length;
			stats = stats.filter((stat) => !ignoreStats.includes(stat));
			const lengthAfter = stats.length;

			// Adjust superCols if ignoreStats removed some
			const superCols = helpers.deepCopy(statsTable.superCols);
			if (superCols?.[0] && lengthBefore !== lengthAfter) {
				const diff = lengthAfter - lengthBefore;
				superCols[0].colspan += diff;
			}

			return {
				playoffs: inputs.playoffs,
				seasons,
				stats,
				superCols,
				team: inputs.team,
				teamOpponent: inputs.teamOpponent,
				ties: season.hasTies(Infinity) || ties,
				otl: g.get("otl") || otl,
				usePts,
			};
		}
	},
});
