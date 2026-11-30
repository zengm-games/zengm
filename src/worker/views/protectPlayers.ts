import { g, helpers } from "../util/index.ts";
import { idb } from "../db/index.ts";
import { bySport } from "../../common/sportFunctions.ts";
import addFirstNameShort from "../util/addFirstNameShort.ts";
import { defineView } from "../util/defineView.ts";
import { player } from "../core/index.ts";

export default defineView({
	id: "protectPlayers",
	load: async () => {
		const expansionDraft = g.get("expansionDraft");
		if (expansionDraft.phase === "setup") {
			// https://stackoverflow.com/a/59923262/786644
			const returnValue = {
				redirectUrl: helpers.leagueUrl(["expansion_draft"]),
			};
			return returnValue;
		} else if (expansionDraft.phase === "draft") {
			// https://stackoverflow.com/a/59923262/786644
			const returnValue = {
				redirectUrl: helpers.leagueUrl(["draft"]),
			};
			return returnValue;
		} else if (
			expansionDraft.phase === "protection" &&
			expansionDraft.allowSwitchTeam
		) {
			// https://stackoverflow.com/a/59923262/786644
			const returnValue = {
				redirectUrl: helpers.leagueUrl(["new_team"]),
			};
			return returnValue;
		}

		const stats = bySport({
			baseball: ["yearsWithTeam", "gp", "keyStats"],
			basketball: ["yearsWithTeam", "gp", "min", "pts", "trb", "ast", "per"],
			football: ["yearsWithTeam", "gp", "keyStats", "av"],
			hockey: ["yearsWithTeam", "gp", "keyStats", "ops", "dps", "ps"],
		} as const);

		const expansionTeam = expansionDraft.expansionTids.includes(
			g.get("userTid"),
		);

		// If the user's team is not an expansion team, show its players
		const players = expansionTeam
			? []
			: addFirstNameShort(
					await player.formatAll(
						await idb.cache.players.indexGetAll(
							"playersByTid",
							g.get("userTid"),
						),
						{
							attrs: [
								"pid",
								"firstName",
								"lastName",
								"age",
								"injury",
								"watch",
								"contract",
								"draft",
								"latestTransaction",
								"latestTransactionSeason",
								"jerseyNumber",
							],
							ratings: ["ovr", "pot", "skills", "pos"],
							stats,
							season: g.get("season"),
							tid: g.get("userTid"),
							showNoStats: true,
							fuzz: true,
						},
					),
				);

		return {
			expansionDraft,
			expansionTeam,
			nextPhase: g.get("nextPhase"),
			players,
			stats,
		};
	},
});
