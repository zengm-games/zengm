import { defaultGameAttributes } from "../../../common/defaultGameAttributes.ts";
import { team } from "../index.ts";
import type formatScheduledEvents from "./formatScheduledEvents.ts";
import type genPlayoffSeries from "./genPlayoffSeries.ts";
import type { BasketballTeamSeason } from "./loadData.basketball.ts";
import type { BasketballStats } from "./loadStats.basketball.ts";
import oldAbbrevTo2020BBGMAbbrev from "./oldAbbrevTo2020BBGMAbbrev.ts";

type InitialTeams = ReturnType<typeof formatScheduledEvents>["initialTeams"];
type InitialTeam = InitialTeams[number];

const genSeasonRow = (t: InitialTeam, season: number) =>
	team.genSeasonRow(
		t,
		undefined,
		season,
		defaultGameAttributes.defaultStadiumCapacity,
	);

const getChampTid = (
	playoffSeries: ReturnType<typeof genPlayoffSeries>,
): number | undefined => {
	const { home, away } = playoffSeries.series.at(-1)![0]!;
	if (away) {
		return (home.won > away.won ? home : away).tid;
	}
};

const RECORD_KEYS = [
	"won",
	"lost",
	"wonHome",
	"lostHome",
	"wonAway",
	"lostAway",
	"wonDiv",
	"lostDiv",
	"wonConf",
	"lostConf",
] as const;

// Add the real results of a season to teams: a teamSeason row with the record, and teamStats rows
export const addTeamSeasons = ({
	basketballStats,
	initialTeams,
	initialTeamsSeason,
	playoffSeries,
	playoffsComplete,
	season,
	teamSeasons,
}: {
	// undefined if this league has no real stats
	basketballStats: BasketballStats | undefined;

	// These are mutated, adding to seasons and stats
	initialTeams: InitialTeams;

	// Teams as they were in this season, like with their old name
	initialTeamsSeason: InitialTeams;

	// undefined if the regular season is still in progress
	playoffSeries: ReturnType<typeof genPlayoffSeries> | undefined;

	// false if the playoffs are just starting or have not started, so nobody should know the results yet
	playoffsComplete: boolean;

	season: number;

	// Keys are abbrevs
	teamSeasons: Record<string, BasketballTeamSeason>;
}) => {
	const champTid =
		playoffSeries && playoffsComplete ? getChampTid(playoffSeries) : undefined;

	for (const t of initialTeamsSeason) {
		const t2 = initialTeams.find((t2) => t2.tid === t.tid);
		if (!t2) {
			throw new Error("t2 not found");
		}

		const abbrev = oldAbbrevTo2020BBGMAbbrev(t.srID);
		const teamSeasonData = teamSeasons[abbrev];
		if (!teamSeasonData) {
			// Must be an expansion team
			continue;
		}

		const teamSeason = genSeasonRow(t, season);
		for (const key of RECORD_KEYS) {
			teamSeason[key] = teamSeasonData[key];
		}
		if (playoffSeries) {
			// While the season is in progress, leave this at 0 because it's only used for average attendance, and attendance of the games already played is not known
			teamSeason.gpHome = teamSeason.wonHome + teamSeason.lostHome;
		}
		if (teamSeasonData.avgAge !== undefined) {
			teamSeason.avgAge = teamSeasonData.avgAge;
		}
		if (teamSeasonData.lastTen) {
			teamSeason.lastTen = [...teamSeasonData.lastTen];
		}
		if (teamSeasonData.streak !== undefined) {
			teamSeason.streak = teamSeasonData.streak;
		}
		teamSeason.srID = t.srID;

		if (playoffSeries) {
			for (const [i, round] of playoffSeries.series.entries()) {
				for (const matchup of round) {
					if (matchup.away?.tid === t.tid || matchup.home.tid === t.tid) {
						if (i === 0) {
							teamSeason.clinchedPlayoffs = "x";
						}
						teamSeason.playoffRoundsWon = i;
					}
				}
			}
		}

		if (champTid !== undefined && teamSeason.tid === champTid) {
			teamSeason.playoffRoundsWon += 1;
		}

		t2.seasons ??= [];
		t2.seasons.push(teamSeason);

		const teamStats = basketballStats?.teamStats[season]?.[abbrev];
		if (teamStats) {
			t2.stats ??= [];
			if (teamStats.regularSeason) {
				t2.stats.push({
					...teamStats.regularSeason,
					tid: t.tid,
					season,
					playoffs: false,
				});
			}
			if (teamStats.playoffs && playoffsComplete) {
				t2.stats.push({
					...teamStats.playoffs,
					tid: t.tid,
					season,
					playoffs: true,
				});
			}
		}
	}
};

// For a season that has not started yet
export const addEmptyTeamSeasons = (
	initialTeams: InitialTeams,
	season: number,
) => {
	for (const t of initialTeams) {
		if (t.disabled) {
			continue;
		}

		t.seasons ??= [];
		t.seasons.push(genSeasonRow(t, season));
	}
};
