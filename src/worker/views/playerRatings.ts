import {
	PHASE,
	RATINGS,
	REMAINING_PLAYOFF_TEAMS_PHASES,
} from "../../common/constants.ts";
import { idb } from "../db/index.ts";
import { g } from "../util/index.ts";
import type {
	Player,
	PlayerAttr,
	PlayerFormatOptions,
	PlayerRatingAttr,
	PlayerStatAttr,
	PlayInTournament,
	PlayoffSeries,
	PlayoffSeriesTeam,
} from "../../common/types.ts";
import { defineView } from "../util/defineView.ts";
import addFirstNameShort from "../util/addFirstNameShort.ts";
import { buffOvrDH } from "./depth.ts";
import { actualPhase } from "../util/actualPhase.ts";
import { player, season } from "../core/index.ts";
import { bySport } from "../../common/sportFunctions.ts";
import type { RouteParams } from "../../ui/router/types.ts";
import { validateSeason, validateTeam } from "../util/processInputs.ts";
import { maxBy } from "../../common/utils.ts";

// The team options supported by getPlayers
export const validatePlayersTeam = (team: string | undefined) =>
	validateTeam(team, ["all", "playoffs", "watch"]);

const processInputs = (params: RouteParams<"playerRatings">) => {
	let season: "all" | "peak" | number;
	if (params.season === "all" || params.season === "peak") {
		season = params.season;
	} else {
		season = validateSeason(params.season);
	}

	return {
		season,
		team: validatePlayersTeam(params.team),
	};
};

export const extraRatings = bySport({
	baseball: ["ovrs", "pots"],
	basketball: [],
	football: ["ovrs", "pots"],
	hockey: ["ovrs", "pots"],
} as const);

export const getActivePlayoffTids = async () => {
	const tids = new Set<number>();
	const phase = actualPhase();
	if (!REMAINING_PLAYOFF_TEAMS_PHASES.has(phase)) {
		return tids;
	}

	let series: PlayoffSeries["series"];
	let playIns: PlayoffSeries["playIns"];

	const playoffSeries = await idb.cache.playoffSeries.get(g.get("season"));
	let currentRound;
	if (playoffSeries) {
		series = playoffSeries.series;
		playIns = playoffSeries.playIns;
		currentRound = playoffSeries.currentRound;
	} else {
		const result = await season.genPlayoffSeries();
		series = result.series;
		playIns = result.playIns;
		currentRound = playIns ? -1 : 0;
	}

	let actualCurrentRound;
	if (currentRound === -1 && playIns) {
		const saveMatchupBoth = (matchup: PlayInTournament[0]) => {
			tids.add(matchup.away.tid);
			tids.add(matchup.home.tid);
		};
		const saveMatchupWinner = (matchup: PlayInTournament[0]) => {
			if (matchup.away.won === 1) {
				tids.add(matchup.away.tid);
			} else if (matchup.home.won === 1) {
				tids.add(matchup.home.tid);
			}
		};
		const saveMatchupWinnerOrBoth = (matchup: PlayInTournament[0]) => {
			if (matchup.away.won === 0 && matchup.home.won === 0) {
				tids.add(matchup.away.tid);
				tids.add(matchup.home.tid);
			} else if (matchup.away.won === 1) {
				tids.add(matchup.away.tid);
			} else if (matchup.home.won === 1) {
				tids.add(matchup.home.tid);
			}
		};

		for (const playIn of playIns) {
			const game78 = playIn[0];
			const game910 = playIn[1];
			const gameFinal = playIn[2];

			if (gameFinal) {
				// First round of play-in has happened, so take the winner of game78 and the winner (or both if it hasn't happened yet) of gameFinal
				saveMatchupWinner(game78);
				saveMatchupWinnerOrBoth(gameFinal);
			} else {
				// First round of play-in is ongoing, so both teams from game78 are still alive and only the winner (or both if it hasn't happened yet) of game910
				saveMatchupBoth(game78);
				saveMatchupWinnerOrBoth(game910);
			}
		}
		actualCurrentRound = 0;
	} else {
		actualCurrentRound = currentRound;
	}

	const matchups = series[actualCurrentRound];
	const numGamesInRound =
		g.get("numGamesPlayoffSeries", "current")[actualCurrentRound] ?? Infinity;
	if (matchups) {
		const saveTid = (t: PlayoffSeriesTeam) => {
			if (!t.pendingPlayIn) {
				tids.add(t.tid);
			}
		};

		// Save any teams that have won their series, or are in a series that is not over yet
		for (const matchup of matchups) {
			if (!matchup.away) {
				saveTid(matchup.home);
			} else {
				if (matchup.away.won >= numGamesInRound) {
					saveTid(matchup.away);
				} else if (matchup.home.won >= numGamesInRound) {
					saveTid(matchup.home);
				} else {
					saveTid(matchup.away);
					saveTid(matchup.home);
				}
			}
		}
	}

	return tids;
};

type PlayersTeam = number | "all" | "playoffs" | "watch";

const getTeamFilter = async (
	team: PlayersTeam,
): Promise<((p: Player) => boolean) | undefined> => {
	if (team === "watch") {
		return (p) => p.watch !== undefined;
	} else if (team === "playoffs") {
		const playoffTids = await getActivePlayoffTids();
		return (p) => playoffTids.has(p.tid);
	}
};

// What each row includes: the columns every page using getPlayers needs, plus the extra ones requested. This also determines which abbrevs formatting needs, so it's used for both loading abbrevs and formatting.
const getRowColumns = (
	attrs: Readonly<PlayerAttr[]>,
	ratings: Readonly<PlayerRatingAttr[]>,
	stats: Readonly<PlayerStatAttr[]>,
) => {
	return {
		attrs: [
			"pid",
			"firstName",
			"lastName",
			"age",
			"contract",
			"injury",
			"hof",
			"watch",
			"tid",
			"abbrev",
			"draft",
			"awards",
			...attrs,
		],
		ratings: ["ovr", "pot", "skills", "pos", ...ratings],
		stats: ["abbrev", "tid", "jerseyNumber", ...stats],
	} satisfies PlayerFormatOptions;
};

// Formats one player for one season, returning undefined if the player should not be shown for that season and team
const createSeasonRowFormatter = (
	season: number,
	team: PlayersTeam,
	columns: ReturnType<typeof getRowColumns>,
	abbrevs: Awaited<ReturnType<typeof player.loadAbbrevs>>,
) => {
	const tid = typeof team === "number" ? team : undefined;
	const currentSeason = season === g.get("season");

	const formatPlayer = player.createFormatter(
		{
			...columns,
			season,

			// showNoStats for current season (so draft picks etc show up on their correct team) or for no team (so free agents show up)
			showNoStats: currentSeason || tid === undefined,
			showRookies: true,
			fuzz: true,
		},
		abbrevs,
	);

	return (pRaw: Player) => {
		const p = formatPlayer(pRaw);

		// stats can only be undefined with showRookies and no showNoStats. But showRookies only has an effect for the current season, when showNoStats is always true, so this doesn't actually remove anything. It's just to make the types work
		if (!p || p.stats === undefined) {
			return;
		}
		const pStats = p.stats;

		// player.format `tid` option doesn't work well enough (factoring in showNoStats and showRookies), so let's do it manually
		// For the current season, use the current abbrev (including FA), not the last stats abbrev
		// For other seasons, use the stats abbrev for filtering
		if (currentSeason) {
			if (tid !== undefined && p.tid !== tid) {
				return;
			}

			pStats.abbrev = p.abbrev;
			pStats.tid = p.tid;
		} else if (tid !== undefined && pStats.tid !== tid) {
			return;
		}

		if (__SPORT === "baseball") {
			buffOvrDH(p);
		}

		return {
			...p,
			stats: pStats,
			season,
		};
	};
};

export const getPlayers = async (
	season: number,
	team: PlayersTeam,
	attrs: Readonly<PlayerAttr[]>,
	ratings: Readonly<PlayerRatingAttr[]>,
	stats: Readonly<PlayerStatAttr[]>,
) => {
	const filter = await getTeamFilter(team);
	const columns = getRowColumns(attrs, ratings, stats);
	const abbrevs = await player.loadAbbrevs({ ...columns, season });
	const formatRow = createSeasonRowFormatter(season, team, columns, abbrevs);

	const rows = await idb.merged.players.getAll(
		g.get("season") === season
			? { nonRetired: true }
			: { activeSeason: season },
		{ filter, map: formatRow },
	);

	return rows.filter((row) => row !== undefined);
};

// Like getPlayers, but with rows from every season a player was in the league. "all" returns all of those rows, "peak" returns only the one with the highest ovr for each player. Ratings are fuzzed, so peak is the season that looks best to the user.
const getPlayersMultiSeason = async (
	type: "all" | "peak",
	team: PlayersTeam,
	attrs: Readonly<PlayerAttr[]>,
	ratings: Readonly<PlayerRatingAttr[]>,
	stats: Readonly<PlayerStatAttr[]>,
) => {
	let filter = await getTeamFilter(team);
	if (typeof team === "number") {
		// Anyone who ever played for this team, or who is on it now but hasn't played for it yet. The row formatter does the exact filtering for each season.
		filter = (p) => p.tid === team || p.stats.some((ps) => ps.tid === team);
	}

	// Rows can be from any season, so load abbrevs for all seasons
	const columns = getRowColumns(attrs, ratings, stats);
	const abbrevs = await player.loadAbbrevs(columns);
	const formatRowBySeason = new Map<
		number,
		ReturnType<typeof createSeasonRowFormatter>
	>();
	const getRowFormatter = (season: number) => {
		let formatRow = formatRowBySeason.get(season);
		if (!formatRow) {
			formatRow = createSeasonRowFormatter(season, team, columns, abbrevs);
			formatRowBySeason.set(season, formatRow);
		}
		return formatRow;
	};

	const currentSeason = g.get("season");

	const rowsByPlayer = await idb.merged.players.getAll(
		team === "watch" ? { watch: true } : { activeAndRetired: true },
		{
			filter,
			map: (p) => {
				// Future seasons are draft prospects who have not played yet
				const seasons = new Set(
					p.ratings
						.map((pr) => pr.season)
						.filter((season) => season <= currentSeason),
				);

				const rows = [];
				for (const season of seasons) {
					const row = getRowFormatter(season)(p);
					if (row) {
						rows.push(row);
					}
				}

				if (type === "peak") {
					const peakRow = maxBy(rows, (row) => row.ratings.ovr);
					return peakRow ? [peakRow] : [];
				}

				return rows;
			},
		},
	);

	return rowsByPlayer.flat();
};

export default defineView({
	id: "playerRatings",
	processInputs,
	load: async ({ inputs, updateEvents, prevInputs }) => {
		if (
			updateEvents.has("firstRun") ||
			((typeof inputs.season !== "number" ||
				inputs.season === g.get("season")) &&
				updateEvents.has("playerMovement")) ||
			(updateEvents.has("newPhase") && g.get("phase") === PHASE.PRESEASON) ||
			(inputs.team === "playoffs" && updateEvents.has("gameSim")) ||
			inputs.season !== prevInputs?.season ||
			inputs.team !== prevInputs?.team
		) {
			const ratings = bySport({
				baseball: RATINGS,
				basketball: [
					"hgt",
					"stre",
					"spd",
					"jmp",
					"endu",
					"ins",
					"dnk",
					"ft",
					"fg",
					"tp",
					"oiq",
					"diq",
					"drb",
					"pss",
					"reb",
				],
				football: [
					"hgt",
					"stre",
					"spd",
					"endu",
					"thv",
					"thp",
					"tha",
					"bsc",
					"elu",
					"rtr",
					"hnd",
					"pbk",
					"rbk",
					"pcv",
					"tck",
					"prs",
					"rns",
					"kpw",
					"kac",
					"ppw",
					"pac",
				],
				hockey: [
					"hgt",
					"stre",
					"spd",
					"endu",
					"pss",
					"wst",
					"sst",
					"stk",
					"oiq",
					"chk",
					"blk",
					"fcf",
					"diq",
					"glk",
				],
			} as const);

			const ratingsAttrs = [...ratings, ...extraRatings];
			const players = addFirstNameShort(
				typeof inputs.season === "number"
					? await getPlayers(inputs.season, inputs.team, [], ratingsAttrs, [])
					: await getPlayersMultiSeason(
							inputs.season,
							inputs.team,
							[],
							ratingsAttrs,
							[],
						),
			);

			return {
				team: inputs.team,
				season: inputs.season,
				players,
				ratings,
			};
		}
	},
});
