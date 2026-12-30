import {
	correlation,
	getAverageByPick,
	getMov,
	getQuality,
	getRanks,
	getRegulars,
	getTeamRatings,
	LEAGUE_METRICS,
	mean,
	NUM_PICKS,
	percent,
	PLAYER_STAT_METRICS,
	sd,
	type Metric,
} from "./metrics.ts";
import { getLeadersSection, NUM_RECENT_SEASONS } from "./league.ts";
import type { Section, SeriesChart } from "./section.ts";
import type {
	LeagueSeason,
	NbaResult,
	PlayerSeason,
	TeamSeason,
} from "./types.ts";

// All real seasons, simmed with the ratings from real players leagues

const NUM_BEST_SEASONS = 50;
const NUM_BEST_PLAYERS = 30;
const NUM_BEST_TEAMS = 20;
const NUM_MISSES = 10;

// Only this many of the best players and seasons are saved for comparisons with other runs, because most of the others won't be on any list
const NUM_SAVED = 2000;

// Someone's peak is the average of this many seasons
const PEAK_SEASONS = 5;

// BPM needs stats that weren't recorded before this
const FIRST_SEASON_BPM = 1974;

const NUM_ROOKIE_SEASONS = 20;

// There are too many players to show all seasons in a scatter plot
const NUM_SCATTER_SEASONS = 10;

// ovr and stats are noisy for players who play less than this
const MIN_MINUTES = 1500;

// Some stats were only recorded for a few players in some seasons, like in the ABA
const MIN_CORRELATION_ROWS = 100;

const TEAM_STATS = [
	{ key: "off", label: "offense" },
	{ key: "def", label: "defense" },
	{ key: "mov", label: "MOV" },
] as const;
type TeamStat = (typeof TEAM_STATS)[number]["key"];
type TeamValues = Record<TeamStat, number>;

type TeamRow = {
	season: number;
	label: string;

	// Relative to the league average, and positive is always good
	real: TeamValues;
	sim: TeamValues;

	// Rank in the league that season
	simRank: TeamValues;
};

type PlayerRow = {
	season: number;
	real: PlayerSeason;
	sim: PlayerSeason;
	ovr: number;

	// Rank among regulars that season. Undefined for everyone else, and for BPM before 1974.
	ovrRank?: number;
	bpmRank?: number;

	// Combination of real advanced stats
	qualityRank?: number;

	// Compared to the number of games the team played
	gamesFraction: number;
};

type Era = { title: string; first: number; last: number };

const getEras = (firstSeason: number, lastSeason: number): Era[] =>
	[
		[1947, 1973],
		[1974, 1999],
		[2000, 2019],
		[2020, Infinity],
	]
		.filter(([, last]) => last! >= firstSeason)
		.map(([first, last]) => ({
			title: `${first}-${String(Math.min(last!, lastSeason)).slice(2)}`,
			first: first!,
			last: last!,
		}));

// First column is all seasons, and then one for each era
const getEraColumns = (eras: Era[]): Section["columns"] => [
	{ title: "All", compare: true },
	...eras.map(({ title }) => ({ title, compare: true })),
];
const getEraValues = <T extends { season: number }>(
	rows: T[],
	eras: Era[],
	get: (rows: T[]) => number,
) => [
	get(rows),
	...eras.map(({ first, last }) =>
		get(rows.filter(({ season }) => season >= first && season <= last)),
	),
];

const getRelativeTeams = (teams: TeamSeason[]) => {
	const rows = teams.map((t) => ({ ...getTeamRatings(t), mov: getMov(t) }));
	const average = {
		off: mean(rows.map((row) => row.off)),
		def: mean(rows.map((row) => row.def)),
		mov: mean(rows.map((row) => row.mov)),
	};
	return rows.map((row): TeamValues => ({
		off: row.off - average.off,
		def: average.def - row.def,
		mov: row.mov - average.mov,
	}));
};

const getTeamRows = (real: LeagueSeason, sim: LeagueSeason): TeamRow[] => {
	const realValues = getRelativeTeams(real.teams);
	const simTeams = real.teams.map(({ id }) =>
		sim.teams.find((t) => t.id === id)!,
	);
	const simValues = getRelativeTeams(simTeams);
	const ranks = Object.fromEntries(
		TEAM_STATS.map(({ key }) => [
			key,
			getRanks(simValues.map((values) => values[key])),
		]),
	);
	return real.teams.map(({ id }, i) => ({
		season: real.season,

		// Some teams that don't exist anymore start with _
		label: `${real.season} ${id.replace("_", "")}`,
		real: realValues[i]!,
		sim: simValues[i]!,
		simRank: {
			off: ranks.off![i]!,
			def: ranks.def![i]!,
			mov: ranks.mov![i]!,
		},
	}));
};

const getPlayerRows = (real: LeagueSeason, sim: LeagueSeason): PlayerRow[] => {
	const simPlayers = new Map(sim.players.map((p) => [p.id, p]));
	const teamGames = new Map(real.teams.map((t) => [t.id, t.stats.gp]));

	const getRanksById = (
		players: PlayerSeason[],
		getValues: (players: PlayerSeason[]) => number[],
	) => {
		const ranks = getRanks(getValues(players));
		return new Map(players.map((p, i) => [p.id, ranks[i]!]));
	};
	const regulars = getRegulars(real, MIN_MINUTES).filter((p) => p.ratings);
	const ovrRanks = getRanksById(regulars, (players) =>
		players.map((p) => p.ratings!.ovr!),
	);
	const regularsBpm = real.season >= FIRST_SEASON_BPM ? regulars : [];
	const bpmRanks = getRanksById(regularsBpm, (players) =>
		players.map((p) => p.stats.bpm),
	);
	const qualityRanks = getRanksById(regularsBpm, getQuality);

	return real.players.flatMap((p) => {
		const simPlayer = simPlayers.get(p.id);
		if (!simPlayer || !p.ratings) {
			return [];
		}
		return {
			season: real.season,
			real: p,
			sim: simPlayer,
			ovr: p.ratings.ovr!,
			ovrRank: ovrRanks.get(p.id),
			bpmRank: bpmRanks.get(p.id),
			qualityRank: qualityRanks.get(p.id),
			gamesFraction: p.stats.gp / teamGames.get(p.team)!,
		};
	});
};

const getTeamsSection = (rows: TeamRow[], eras: Era[]): Section => {
	const getBest = (key: TeamStat, whose: "real" | "sim") => (rows: TeamRow[]) =>
		mean(
			rows
				.toSorted((a, b) => b.real[key] - a.real[key])
				.slice(0, Math.ceil(0.05 * rows.length))
				.map((row) => row[whose][key]),
		);

	return {
		title: "Historical teams",
		subtitle: "compared to the league average that season, positive is good",
		columns: getEraColumns(eras),
		charts: TEAM_STATS.map(({ key, label }) => ({
			type: "scatter",
			title:
				key === "mov" ? "MOV" : `Team ${label}, points per 100 possessions`,
			xTitle: "Real",
			yTitle: "In the game",
			digits: 1,
			sign: true,
			diagonal: true,
			points: rows.map((row) => ({
				label: row.label,
				x: row.real[key],
				y: row.sim[key],
			})),
		})),
		rows: [
			...TEAM_STATS.map(({ key, label }) => ({
				label: `Correlation with real ${label}`,
				digits: 2,
				values: getEraValues(rows, eras, (rows) =>
					correlation(
						rows.map((row) => row.real[key]),
						rows.map((row) => row.sim[key]),
					),
				),
			})),
			...TEAM_STATS.flatMap(({ key, label }) =>
				(["real", "sim"] as const).map((whose) => ({
					label: `Best 5% by real ${label}, ${whose === "real" ? "in real life" : "in the game"}`,
					digits: 1,
					sign: true,
					values: getEraValues(rows, eras, getBest(key, whose)),
				})),
			),
		],
		notes: [
			"Real results include luck, so the best real teams should be a bit worse in the game. Before 1974 the number of possessions is estimated.",
		],
	};
};

const TEAM_COLUMNS: Section["columns"] = [
	{ title: "In the game", compare: true, role: "now" },
	{ title: "Real", role: "target" },
];

const getBestTeamsSections = (rows: TeamRow[]): Section[] =>
	(
		[
			["mov", "Best teams", "MOV"],
			["def", "Best defensive teams", "points allowed per 100 possessions"],
			["off", "Best offensive teams", "points per 100 possessions"],
		] as const
	).map(([key, title, subtitle]) => ({
		title,
		subtitle: `${subtitle}, compared to the league average`,
		chart: "axis",
		columns: [
			...TEAM_COLUMNS,
			{ title: "Rank in the game", compare: true, digits: 0, sign: false },
		],
		rows: rows
			.toSorted((a, b) => b.real[key] - a.real[key])
			.slice(0, NUM_BEST_TEAMS)
			.map((row) => ({
				label: row.label,
				digits: 1,
				sign: true,
				values: [row.sim[key], row.real[key], row.simRank[key]],
			})),
		notes: ["The rank is only among teams from the same season."],
	}));

const getMissesSection = (rows: TeamRow[]): Section => {
	const sorted = rows.toSorted(
		(a, b) => b.sim.mov - b.real.mov - (a.sim.mov - a.real.mov),
	);
	const toRow = (row: TeamRow) => ({
		label: row.label,
		digits: 1,
		sign: true,
		values: [row.sim.mov, row.real.mov],
	});
	return {
		title: "Teams with the biggest misses",
		subtitle: "MOV",
		chart: "axis",
		columns: TEAM_COLUMNS,
		rows: [...sorted.slice(0, NUM_MISSES), ...sorted.slice(-NUM_MISSES)].map(
			toRow,
		),
		savedRows: sorted.slice(NUM_MISSES, -NUM_MISSES).map(toRow),
		notes: [
			`The first ${NUM_MISSES} are too good in the game, and the last ${NUM_MISSES} are too bad.`,
		],
	};
};

const RANK_COLUMN = { digits: 0, sign: false } as const;

const getPlayerLabel = ({ real, season }: PlayerRow) =>
	`${real.name} ${season}`;

// Players who missed most of the season don't count
const getFullSeasons = (rows: PlayerRow[]) =>
	rows.filter((row) => row.gamesFraction >= 0.5);

const getBestSeasonsSection = (allRows: PlayerRow[]): Section => {
	const rows = getFullSeasons(allRows)
		.toSorted((a, b) => b.ovr - a.ovr || b.sim.stats.bpm - a.sim.stats.bpm)
		.slice(0, NUM_SAVED)
		.map((row) => ({
			label: getPlayerLabel(row),
			digits: 1,
			values: [
				row.ovr,
				row.real.stats.bpm,
				row.bpmRank,
				row.sim.stats.bpm,
				row.real.age,
			],
		}));
	return {
		title: `Top ${NUM_BEST_SEASONS} real player seasons`,
		subtitle: "by ovr",
		columns: [
			{ title: "ovr", compare: true, digits: 0 },
			{ title: "Real BPM" },
			{ title: "Real BPM rank", ...RANK_COLUMN },
			{ title: "BPM in the game", compare: true },
			{ title: "Age", ...RANK_COLUMN },
		],
		rows: rows.slice(0, NUM_BEST_SEASONS),
		savedRows: rows.slice(NUM_BEST_SEASONS),
		notes: [
			`Players who missed more than half of the season are not included. The rank is among players with ${MIN_MINUTES}+ minutes that season. BPM starts in ${FIRST_SEASON_BPM}.`,
		],
	};
};

const getBestPlayersSection = (rows: PlayerRow[]): Section => {
	const players = Map.groupBy(getFullSeasons(rows), (row) => row.real.id);
	const peaks = [...players.values()]
		.filter((seasons) => seasons.length >= PEAK_SEASONS)
		.map((seasons) => {
			const best = seasons
				.toSorted((a, b) => b.ovr - a.ovr)
				.slice(0, PEAK_SEASONS);
			return {
				label: best[0]!.real.name,
				digits: 1,
				values: [
					mean(best.map((row) => row.ovr)),
					mean(best.map((row) => row.real.stats.bpm)),
					mean(best.map((row) => row.sim.stats.bpm)),
				],
			};
		})
		.toSorted((a, b) => b.values[0]! - a.values[0]!)
		.slice(0, NUM_SAVED);
	return {
		title: `Top ${NUM_BEST_PLAYERS} real players`,
		subtitle: `average of each player's best ${PEAK_SEASONS} seasons by ovr`,
		columns: [
			{ title: "ovr", compare: true },
			{ title: "Real BPM", compare: true },
			{ title: "BPM in the game", compare: true },
		],
		rows: peaks.slice(0, NUM_BEST_PLAYERS),
		savedRows: peaks.slice(NUM_BEST_PLAYERS),
	};
};

const TALL = (100 * (82 - 66)) / 27; // 6'10"

const getBpmSection = (
	rows: PlayerRow[],
	mvps: NbaResult["mvps"],
	eras: Era[],
): Section => {
	const regulars = rows.filter((row) => row.bpmRank !== undefined);
	const lastSeason = Math.max(...regulars.map((row) => row.season));

	const get = {
		ovr: (row: PlayerRow) => row.ovr,
		real: (row: PlayerRow) => row.real.stats.bpm,
		sim: (row: PlayerRow) => row.sim.stats.bpm,
	};
	const getCorrelationRow = (
		label: string,
		x: keyof typeof get,
		y: keyof typeof get,
	) => ({
		label,
		digits: 2,
		values: getEraValues(regulars, eras, (rows) =>
			correlation(rows.map(get[x]), rows.map(get[y])),
		),
	});
	const getRankRow = (label: string, filter: (row: PlayerRow) => boolean) => ({
		label,
		digits: 1,
		values: getEraValues(regulars.filter(filter), eras, (rows) =>
			mean(rows.map((row) => row.ovrRank!)),
		),
	});
	const isTop10 = (row: PlayerRow) => row.qualityRank! <= 10;

	return {
		title: "ovr and BPM of real players",
		subtitle: `${MIN_MINUTES}+ minutes`,
		columns: getEraColumns(eras),
		charts: (["real", "sim"] as const).map((key) => ({
			type: "scatter",
			title: `Last ${NUM_SCATTER_SEASONS} seasons, ${key === "real" ? "real BPM" : "BPM in the game"}`,
			xTitle: "ovr",
			yTitle: "BPM",
			digits: 1,
			points: regulars
				.filter((row) => row.season > lastSeason - NUM_SCATTER_SEASONS)
				.map((row) => ({
					label: getPlayerLabel(row),
					x: row.ovr,
					y: get[key](row),
				})),
		})),
		rows: [
			getCorrelationRow("Correlation of ovr and real BPM", "ovr", "real"),
			getCorrelationRow("Correlation of ovr and BPM in the game", "ovr", "sim"),
			getCorrelationRow(
				"Correlation of BPM in the game and real BPM",
				"sim",
				"real",
			),
			getRankRow(
				"Average ovr rank of the MVP",
				(row) => mvps[row.season] === row.real.id,
			),
			getRankRow(
				`Average ovr rank of real top 10 players, 6'10" and up`,
				(row) => isTop10(row) && row.real.hgt >= TALL,
			),
			getRankRow(
				`Average ovr rank of real top 10 players, under 6'10"`,
				(row) => isTop10(row) && row.real.hgt < TALL,
			),
		],
		notes: ["Real top 10 is by the average of BPM, PER, and WS/48."],
	};
};

// Highest height rating in each group. The rating is 0 for 5'6" and 100 for 7'9".
const inchesToRating = (inches: number) => (100 * (inches - 66)) / 27;
const HEIGHTS = [
	{ label: `6'2" and under`, max: inchesToRating(74.5) },
	{ label: `6'3" to 6'5"`, max: inchesToRating(77.5) },
	{ label: `6'6" to 6'8"`, max: inchesToRating(80.5) },
	{ label: `6'9" to 6'10"`, max: inchesToRating(82.5) },
	{ label: `6'11" and up`, max: Infinity },
];

const getHeightSection = (rows: PlayerRow[]): Section => {
	const regulars = rows.filter((row) => row.bpmRank !== undefined);

	// Average ovr of players with the same real BPM
	const bpms = regulars.map((row) => row.real.stats.bpm);
	const ovrs = regulars.map((row) => row.ovr);
	const slope = (correlation(bpms, ovrs) * sd(ovrs)) / sd(bpms);
	const getExpectedOvr = (row: PlayerRow) =>
		mean(ovrs) + slope * (row.real.stats.bpm - mean(bpms));
	const expected = new Map(regulars.map((row) => [row, getExpectedOvr(row)]));

	return {
		title: "Bias by height",
		subtitle: `real players, ${MIN_MINUTES}+ minutes`,
		chart: "axis",
		columns: [
			{
				title: "ovr, vs players with the same real BPM",
				compare: true,
				role: "now",
			},
			{ title: "BPM in the game, vs real BPM", compare: true },
			{ title: "Number of seasons", ...RANK_COLUMN },
		],
		rows: HEIGHTS.map(({ label, max }, i) => {
			const min = i === 0 ? -Infinity : HEIGHTS[i - 1]!.max;
			const group = regulars.filter(
				({ real }) => real.hgt > min && real.hgt <= max,
			);
			return {
				label,
				digits: 1,
				sign: true,
				values: [
					mean(group.map((row) => row.ovr - expected.get(row)!)),
					mean(group.map((row) => row.sim.stats.bpm - row.real.stats.bpm)),
					group.length,
				],
			};
		}),
		notes: [
			"Real BPM is probably too high for some types of big men, so this doesn't have to be 0.",
		],
	};
};

type StatPair = { season: number; real: number; sim: number };

// Compared to the average that season, so changes in the league over time don't matter
const subtractAverages = (pairs: StatPair[]): StatPair[] =>
	[...Map.groupBy(pairs, (pair) => pair.season).values()].flatMap((season) => {
		const averageReal = mean(season.map((pair) => pair.real));
		const averageSim = mean(season.map((pair) => pair.sim));
		return season.map((pair) => ({
			season: pair.season,
			real: pair.real - averageReal,
			sim: pair.sim - averageSim,
		}));
	});

// How similar are stats in the game to real life? This is for either players or teams.
const getCorrelationsSection = <T>(
	title: string,
	subtitle: string,
	rows: { season: number; real: T; sim: T }[],
	stats: { label: string; get: (row: T) => number | undefined }[],
	eras: Era[],
): Section => ({
	title,
	subtitle: `correlation with real life, ${subtitle}`,
	columns: getEraColumns(eras),
	rows: stats.map(({ get, label }) => {
		const pairs = rows.flatMap(({ real, season, sim }) => {
			const pair = { season, real: get(real), sim: get(sim) };
			return Number.isFinite(pair.real) && Number.isFinite(pair.sim)
				? [pair as StatPair]
				: [];
		});
		return {
			label,
			digits: 2,
			values: getEraValues(subtractAverages(pairs), eras, (pairs) =>
				pairs.length < MIN_CORRELATION_ROWS
					? Number.NaN
					: correlation(
							pairs.map((pair) => pair.real),
							pairs.map((pair) => pair.sim),
						),
			),
		};
	}),
});

const getSeasonsSection = (
	real: LeagueSeason[],
	sims: LeagueSeason[],
): Section => ({
	title: "League averages in real seasons",
	subtitle: "per game",
	columns: [],
	rows: [],
	charts: LEAGUE_METRICS.map(({ digits, get, label }: Metric) => ({
		type: "line",
		title: label,
		x: real.map(({ season }) => season),
		xTitle: "",
		digits,
		hideZero: true,
		lines: [
			{ role: "target", values: real.map(get) },
			{ role: "now", values: sims.map(get) },
		],
	})),
	notes: [
		"The NBA line starts when the stat was first recorded. Before 1974 the number of possessions is estimated.",
		"Everywhere else in this part, players miss as many games as in real life. But here they miss about 10%, like in the game, because this is about what users will see.",
	],
});

const getTalentSection = (rows: PlayerRow[], real: LeagueSeason[]): Section => {
	const seasons = Map.groupBy(rows, (row) => row.season);
	const getChart = (
		title: string,
		get: (rows: PlayerRow[], numTeams: number) => number,
		options: Partial<SeriesChart> = {},
	): SeriesChart => ({
		type: "line",
		title,
		x: real.map(({ season }) => season),
		xTitle: "",
		digits: 1,
		lines: [
			{
				role: "now",
				values: real.map(({ season, teams }) =>
					get(seasons.get(season)!, teams.length),
				),
			},
		],
		...options,
	});
	return {
		title: "Talent in each real season",
		columns: [],
		rows: [],
		charts: [
			...[60, 70, 75, 80].map((minOvr) =>
				getChart(
					`Players with ${minOvr}+ ovr, per 30 teams`,
					(rows, numTeams) =>
						(30 * rows.filter((row) => row.ovr >= minOvr).length) / numTeams,
				),
			),
			getChart("Best ovr", (rows) => Math.max(...rows.map((row) => row.ovr)), {
				digits: 0,
				hideZero: true,
			}),
			getChart("Rookies, % of players with 50+ ovr", (rows) =>
				percent(
					rows.filter((row) => row.ovr >= 50),
					(row) => row.real.rookie,
				),
			),
		],
		notes: [
			`Compare with "Histograms of ratings", which has the same numbers for random players.`,
		],
	};
};

const getRookiesSection = (
	rows: PlayerRow[],
	real: LeagueSeason[],
): Section => {
	const seasons = real.slice(-NUM_ROOKIE_SEASONS);
	const numGames = new Map(
		seasons.map(({ season, teams }) => [
			season,
			Math.max(...teams.map((t) => t.stats.gp)),
		]),
	);
	const rookies = rows.filter(
		(row) => row.real.rookie && numGames.has(row.season),
	);
	const getValues = (whose: "real" | "sim") =>
		getAverageByPick(
			rookies.map((row) => ({
				pick: row.real.pick,

				// Some seasons were shorter
				value: (82 * row[whose].stats.vorp) / numGames.get(row.season)!,
			})),
			seasons.length,
		);
	return {
		title: "Real rookies by draft position",
		columns: [],
		rows: [],
		charts: [
			{
				type: "line",
				title: `Rookie season VORP, ${seasons[0]!.season} to ${seasons.at(-1)!.season}`,
				x: Array.from({ length: NUM_PICKS }, (_, i) => i + 1),
				xTitle: "Pick",
				digits: 2,
				lines: [
					{ role: "target", values: getValues("real") },
					{ role: "now", values: getValues("sim") },
				],
			},
		],
		notes: [
			"Averages, including players who never make it. After #3, nearby picks are included too. For random players, this is in the careers sections.",
		],
	};
};

/**
 * @param sims Every season, when players miss as many games as in real life.
 * @param averageSims Same, but when they miss as many games as they usually do in the game. For league averages.
 */
export const getRealSections = (
	nba: NbaResult,
	sims: LeagueSeason[],
	averageSims: LeagueSeason[],
): Section[] => {
	const pairs = nba.seasons.map((real, i) => [real, sims[i]!] as const);
	const teams = pairs.flatMap(([real, sim]) => getTeamRows(real, sim));
	const players = pairs.flatMap(([real, sim]) => getPlayerRows(real, sim));

	const lastSeason = nba.seasons.at(-1)!.season;
	const eras = getEras(nba.seasons[0]!.season, lastSeason);
	const erasBpm = getEras(FIRST_SEASON_BPM, lastSeason);

	return [
		getLeadersSection(
			"Best in the league with real players",
			sims.slice(-NUM_RECENT_SEASONS),
			nba.seasons.slice(-NUM_RECENT_SEASONS),
		),
		getBestSeasonsSection(players),
		getBestPlayersSection(players),
		getBpmSection(players, nba.mvps, erasBpm),
		getHeightSection(players),
		getCorrelationsSection(
			"Stats of real players",
			`per 36 minutes, ${MIN_MINUTES}+ minutes`,
			players.filter((row) => row.ovrRank !== undefined),
			PLAYER_STAT_METRICS,
			eras,
		),
		getTeamsSection(teams, eras),
		...getBestTeamsSections(teams),
		getMissesSection(teams),
		getCorrelationsSection(
			"Stats of real teams",
			"per game",
			pairs.flatMap(([real, sim]) =>
				real.teams.map((t) => ({
					season: real.season,

					// Like a league with only one team
					real: { ...real, teams: [t] },
					sim: { ...sim, teams: sim.teams.filter(({ id }) => id === t.id) },
				})),
			),
			LEAGUE_METRICS,
			eras,
		),
		getRookiesSection(players, nba.seasons),
		getTalentSection(players, nba.seasons),
		getSeasonsSection(nba.seasons, averageSims),
	];
};
