import {
	getLeader,
	getRatingsDistribution,
	getSpread,
	getTeamSpread,
	LEADER_STATS,
	LEAGUE_METRICS,
	mean,
	PLAYER_METRICS,
	PLAYER_STAT_METRICS,
	sd,
	TEAM_METRICS,
	type Metric,
} from "./metrics.ts";
import type { Column, Section, SeriesChart } from "./section.ts";
import type { LeagueSeason, Ratings, SeasonResult } from "./types.ts";

// Default settings should be like these
export const NUM_RECENT_SEASONS = 5;

// In random players leagues, teams have 13 to 15 players
const ROSTER_SIZE = 15;

const BIN_SIZE = 5;
const BINS = Array.from({ length: 100 / BIN_SIZE }, (_, i) => i * BIN_SIZE);

export const NOW: Column = { title: "Now", compare: true, role: "now" };
export const STANDARD_ERROR: Column = { title: "±", role: "se", sign: false };

export const getStandardError = (values: number[]) =>
	sd(values) / Math.sqrt(values.length - 1);

export const getSeasonsLabel = (seasons: { season: number }[]) =>
	`NBA ${seasons[0]!.season}-${String(seasons.at(-1)!.season).slice(2)}`;

export const getRange = (values: number[]): [number, number] => [
	Math.min(...values),
	Math.max(...values),
];

// Everybody on a team in random players leagues, and the same number of real players
const getRosterRatings = (leagues: LeagueSeason[]): Ratings[] =>
	leagues.flatMap(({ players, teams }) =>
		players
			.toSorted((a, b) => b.stats.min - a.stats.min)
			.slice(0, ROSTER_SIZE * teams.length)
			.map(({ ratings }) => ratings)
			.filter((ratings) => ratings !== undefined),
	);

const getHistogram = (rows: Ratings[], rating: string) => {
	const counts = BINS.map(() => 0);
	for (const ratings of rows) {
		const bin = Math.floor(ratings[rating]! / BIN_SIZE);
		counts[Math.min(bin, BINS.length - 1)]! += 1;
	}
	return counts.map((count) => (100 * count) / rows.length);
};

const getRatingsSections = (
	ratingKeys: string[],
	nba: LeagueSeason[],
	results: SeasonResult[],
): Section[] => {
	const random = results.flatMap(({ players }) =>
		players.filter((p) => p.tid >= 0).map((p) => p.ratings),
	);
	const real = getRosterRatings(nba);
	const allKeys = [...ratingKeys, "ovr"];

	const getCountRow = (minOvr: number) => {
		const count = (rows: Ratings[], numLeagues: number) =>
			rows.filter((ratings) => ratings.ovr! >= minOvr).length / numLeagues;
		return {
			label: `Players with ${minOvr}+ ovr, per season`,
			digits: 1,
			values: [count(random, results.length), count(real, nba.length)],
		};
	};

	return [
		{
			title: "Histograms of ratings",
			subtitle: "percent of players, new random players leagues",
			charts: allKeys.map((rating): SeriesChart => ({
				type: "histogram",
				title: rating,
				x: BINS,
				xTitle: "",
				digits: 1,
				lines: [
					{ role: "now", values: getHistogram(random, rating) },
					{ role: "target", values: getHistogram(real, rating) },
				],
			})),
			columns: [
				{ title: "Random players", compare: true, role: "now" },
				{ title: "Real players", compare: true, role: "target" },
			],
			rows: [50, 60, 70, 75, 80].map(getCountRow),
			notes: [
				`Real players are the ones in ${getSeasonsLabel(nba)} with the most minutes, ${ROSTER_SIZE} per team.`,
			],
		},
		{
			title: "Ratings",
			subtitle: "ages 24 to 30, on a team",
			chart: "distribution",
			domain: [0, 100],
			columns: [
				{ title: "Average", compare: true, role: "now" },
				{ title: "SD", compare: true, role: "sd" },
				{ title: "80+ (%)", compare: true },
				{ title: "90+ (%)", compare: true },
			],
			rows: allKeys.map((rating) => {
				const row = getRatingsDistribution(
					results.flatMap(({ players }) => players),
					rating,
				);
				return {
					label: rating,
					digits: 1,
					values: [row.mean, row.sd, row.over80, row.over90],
				};
			}),
		},
	];
};

type LeagueMetric = Metric & { real?: boolean };

// Compare the average of some simmed leagues with the average of some NBA seasons
const createComparison = (leagues: LeagueSeason[], nba: LeagueSeason[]) => {
	const columns: Column[] = [
		NOW,
		STANDARD_ERROR,
		{ title: getSeasonsLabel(nba), role: "target" },
	];

	const toRow = ({ digits, get, label, real = true, unit }: LeagueMetric) => {
		const values = leagues.map(get);
		const nbaValues = real ? nba.map(get) : undefined;
		return {
			label,
			digits,
			unit,
			values: [
				mean(values),
				getStandardError(values),
				nbaValues && mean(nbaValues),
			],
			range: nbaValues && getRange(nbaValues),
		};
	};
	return (
		title: string,
		subtitle: string | undefined,
		metrics: LeagueMetric[],
	): Section => ({
		title,
		subtitle,
		chart: "range",
		columns,
		rows: metrics.map(toRow),
	});
};

export const getLeadersSection = (
	title: string,
	leagues: LeagueSeason[],
	nba: LeagueSeason[],
) =>
	createComparison(leagues, nba)(
		title,
		"players with 1000+ minutes",
		LEADER_STATS.map((stat) => ({
			...stat,
			get: (league) => getLeader(league, stat),
		})),
	);

// Random players leagues, compared with recent NBA seasons
export const getLeagueSections = (
	ratingKeys: string[],
	nba: LeagueSeason[],
	results: SeasonResult[],
): Section[] => {
	const leagues = results.map((result) => result.league);
	const toSection = createComparison(leagues, nba);

	return [
		toSection("League averages", "per game", LEAGUE_METRICS),
		toSection("Players", undefined, PLAYER_METRICS),
		getLeadersSection("Best in the league", leagues, nba),
		toSection(
			"How much players differ",
			"SD, per 36 minutes",
			PLAYER_STAT_METRICS.map((stat) => ({
				...stat,
				get: (league) => getSpread(league, stat).sd,
			})),
		),
		toSection(
			"Correlation with height",
			"per 36 minutes",
			PLAYER_STAT_METRICS.map((stat) => ({
				...stat,
				digits: 2,
				get: (league) => getSpread(league, stat).hgt,
			})),
		),
		toSection(
			"Teams",
			undefined,
			TEAM_METRICS.map((metric) => ({
				...metric,
				real: !metric.label.includes("team ovr"),
			})),
		),
		...(
			[
				["How much teams differ", "own"],
				["How much teams differ on defense", "opp"],
			] as const
		).map(([title, whose]) =>
			toSection(
				title,
				whose === "own" ? "SD, per game" : "SD of what they allow, per game",
				LEAGUE_METRICS.map((metric) => ({
					...metric,
					digits: 2,
					get: (league) => getTeamSpread(league, metric, whose),
				})),
			),
		),
		...getRatingsSections(ratingKeys, nba, results),
	];
};
