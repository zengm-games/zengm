import { PHASE } from "../../../common/constants.ts";
import type { Phase } from "../../../common/types.ts";
import type { Basketball } from "./loadData.basketball.ts";

type TeamsRow = Basketball["teams"][string][number];

// Find the team a player was on at a specific point in a season, from his rows in basketball.teams. Returns undefined if he wasn't on a team yet.
export const getTeamsRow = (
	teamsRows: TeamsRow[],
	season: number,
	phase: Phase,
) => {
	const rows = teamsRows.filter(
		(row) =>
			row.season === season && (row.phase === undefined || row.phase <= phase),
	);

	// Rows with no phase are either from the preseason or (in older seasons, where there can be many) from some unknown point during the season, in order. A row with a phase is always more recent than those.
	if (phase < PHASE.PLAYOFFS && rows.at(-1)?.phase === undefined) {
		return rows[0];
	}

	return rows.at(-1);
};
