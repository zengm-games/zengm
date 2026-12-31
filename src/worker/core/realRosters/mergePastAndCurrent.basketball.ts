import type { Basketball } from "./loadData.basketball.ts";
import type { BasketballStats } from "./loadStats.basketball.ts";

// Real player data is split into two files, so that updating the current season during the real season doesn't make users download all the past seasons again. The split is done by split-json.ts in the bbgm-rosters repo, which also uses these functions to confirm that merging the files gives back the original data.

// Keys that are entirely in one file. All other keys are in both.
type OnlyPastKey =
	| "expansionDrafts"
	| "freeAgents"
	| "relatives"
	| "retiredJerseyNumbers"
	| "scheduledEventsGameAttributes"
	| "scheduledEventsTeams";
type OnlyCurrentKey = "inProgressSeason";

export type BasketballPast = Omit<Basketball, OnlyCurrentKey>;
export type BasketballCurrent = Omit<Basketball, OnlyPastKey>;

// For objects where each player has rows from many seasons, so his rows can be split between the two files
const mergeRowsBySlug = <Row>(
	first: Record<string, Row[]>,
	second: Record<string, Row[]>,
) => {
	const merged = { ...first };
	for (const [slug, rows] of Object.entries(second)) {
		const firstRows = merged[slug];
		merged[slug] = firstRows ? [...firstRows, ...rows] : rows;
	}
	return merged;
};

export const mergeData = (
	past: BasketballPast,
	current: BasketballCurrent,
): Basketball => {
	return {
		...past,
		inProgressSeason: current.inProgressSeason,

		awards: mergeRowsBySlug(past.awards, current.awards),
		teams: mergeRowsBySlug(past.teams, current.teams),

		// Unlike everything else, injuries are sorted with the most recent first
		injuries: mergeRowsBySlug(current.injuries, past.injuries),

		// Sorted by slug and then season. Sorting is stable, so seasons remain in order.
		ratings: [...past.ratings, ...current.ratings].sort((a, b) => {
			if (a.slug === b.slug) {
				return 0;
			}
			return a.slug < b.slug ? -1 : 1;
		}),

		// Each player is entirely in one file
		bios: { ...past.bios, ...current.bios },
		salaries: { ...past.salaries, ...current.salaries },

		// Each season is entirely in one file
		draftPicks: { ...past.draftPicks, ...current.draftPicks },
		playIns: { ...past.playIns, ...current.playIns },
		playoffSeries: { ...past.playoffSeries, ...current.playoffSeries },
		teamSeasons: { ...past.teamSeasons, ...current.teamSeasons },
	};
};

export const mergeStats = (
	past: BasketballStats,
	current: BasketballStats,
): BasketballStats => {
	return {
		stats: mergeRowsBySlug(past.stats, current.stats),

		// Each season is entirely in one file
		seasonLeaders: { ...past.seasonLeaders, ...current.seasonLeaders },
		teamStats: { ...past.teamStats, ...current.teamStats },
	};
};
