import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { getCareerSections } from "./careers.ts";
import {
	getMov,
	getNbaPlayoffChanges,
	getNbaPlayoffMarginSlope,
	getNbaSeriesPercent,
	getPlayoffChanges,
	getPlayoffMarginSlope,
	getRatingsDistribution,
	getRealMetrics,
	getSpread,
	getTypeMetrics,
	LEAGUE_METRICS,
	mean,
	PLAYER_METRICS,
	PLAYOFF_CHANGES,
	SPREAD_STATS,
	TEAM_METRICS,
} from "./metrics.ts";
import { DEFAULT_NUM_THREADS, type Pool, root, usePool } from "./pool.ts";
import {
	toHtml,
	toSavedRun,
	type Column,
	type SavedRun,
	type Section,
} from "./report.ts";
import type {
	History,
	LeagueSeason,
	MarginResult,
	NbaResult,
	PlayoffsResult,
	RatingResult,
	RealResult,
	SeasonResult,
	SeriesResult,
	Task,
} from "./types.ts";

const DEFAULT_SECTIONS = [
	"league",
	"types",
	"playoffs",
	"ratings",
	"lineups",
	"real",
] as const;
const SECTIONS = [...DEFAULT_SECTIONS, "careers"] as const;
type SectionName = (typeof SECTIONS)[number];

// Enough for at least 5 draft classes with complete careers
const MIN_CAREER_SEASONS = 25;

const RATINGS = [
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
];

const LINEUPS = [
	"0 bigs",
	"1 big",
	"2 bigs",
	"3 bigs",
	"4 bigs",
	"5 bigs",
	"All PG",
	"All C",
	"All 3-point shooters",
	"No 3-point shooters",
	"All ballhandlers",
	"No ballhandlers",
];

const HELP = `Usage: node analysis/game-sim-basketball/scorecard.ts [sections] [options]

Writes the results to data-scorecard.html

Sections (default is all of them except careers, because that's slower):
  league    League averages, and distributions of players, teams, and ratings
  types     How many types of real players show up in random players leagues
  playoffs  What changes in the playoffs, and how often the better team wins
  ratings   Value of +10 in each rating
  lineups   Unbalanced lineups, like all PG or all C
  real      Real teams and stars since 1980
  careers   Career arcs, draft value, and teams over time, from playing many
            seasons of the actual game. Takes about 10 minutes
  all       All of them, including careers

Options:
  --save <name>     Save the results
  --compare <name>  Show the results of a saved run next to this one
  --leagues <n>     Number of random players leagues (default 12)
  --scale <n>       Multiply the number of games in the other sections, like 0.2
                    for a quick look or 4 for less noise (default 1)
  --career-leagues <n>  Number of leagues in the careers section (default 4)
  --seasons <n>     Number of seasons in the careers section (default 50)
  --seed <n>        Use different random players (default 1)
  --threads <n>     Each one uses about 400 MB of memory in the real section, and
                    1 GB in careers (default is based on your CPU, up to 8)`;

const parseOptions = () => {
	const { positionals, values } = parseArgs({
		allowPositionals: true,
		options: {
			"career-leagues": { type: "string", default: "4" },
			compare: { type: "string" },
			help: { type: "boolean" },
			leagues: { type: "string", default: "12" },
			save: { type: "string" },
			scale: { type: "string", default: "1" },
			seasons: { type: "string", default: "50" },
			seed: { type: "string", default: "1" },
			threads: {
				type: "string",
				default: String(DEFAULT_NUM_THREADS),
			},
		},
	});

	const parseNumber = (
		key:
			| "career-leagues"
			| "leagues"
			| "scale"
			| "seasons"
			| "seed"
			| "threads",
	) => {
		const number = Number(values[key]);
		if (!(number > 0) || (key !== "scale" && !Number.isInteger(number))) {
			throw new Error(`Invalid value for --${key}: ${values[key]}`);
		}
		return number;
	};

	const sections = new Set<SectionName>();
	for (const name of positionals) {
		if (name === "all") {
			for (const section of SECTIONS) {
				sections.add(section);
			}
			continue;
		}

		const section = SECTIONS.find((row) => row === name);
		if (!section) {
			throw new Error(
				`Invalid section "${name}". Valid sections: ${SECTIONS.join(", ")}, all`,
			);
		}
		sections.add(section);
	}

	const seasons = parseNumber("seasons");
	if (seasons < MIN_CAREER_SEASONS) {
		throw new Error(`--seasons must be at least ${MIN_CAREER_SEASONS}`);
	}

	return {
		careerLeagues: parseNumber("career-leagues"),
		compare: values.compare,
		help: values.help,
		leagues: parseNumber("leagues"),
		save: values.save,
		scale: parseNumber("scale"),
		seasons,
		sections:
			sections.size > 0 ? sections : new Set<SectionName>(DEFAULT_SECTIONS),
		seed: parseNumber("seed"),
		threads: parseNumber("threads"),
	};
};

// Starts with "data" so that .gitignore ignores it
const getSavedPath = (name: string) => {
	return path.join(import.meta.dirname, `data-${name}.json`);
};

const HTML_PATH = path.join(import.meta.dirname, "data-scorecard.html");

const NOW: Column = { title: "Now", compare: true, role: "now" };
const STANDARD_ERROR: Column = { title: "±", role: "se", sign: false };

const getStandardError = (values: number[]) => {
	const average = mean(values);
	const variance =
		values.reduce((sum, value) => sum + (value - average) ** 2, 0) /
		(values.length - 1);
	return Math.sqrt(variance / values.length);
};

const getRange = (values: number[]): [number, number] => {
	return [Math.min(...values), Math.max(...values)];
};

const getMargin = (results: MarginResult[]) => {
	const total = { sum: 0, sumSquares: 0, n: 0 };
	for (const result of results) {
		total.sum += result.sum;
		total.sumSquares += result.sumSquares;
		total.n += result.n;
	}
	const margin = total.sum / total.n;
	return {
		margin,
		se: Math.sqrt((total.sumSquares / total.n - margin ** 2) / total.n),
	};
};

const getSeasonsLabel = (seasons: { season: number }[]) => {
	return `NBA ${seasons[0]!.season}-${String(seasons.at(-1)!.season).slice(2)}`;
};

const leagueSections = (
	nba: LeagueSeason[],
	results: SeasonResult[],
): Section[] => {
	const leagues = results.map((result) => result.league);
	const players = results.flatMap((result) => result.players);
	const columns: Column[] = [
		NOW,
		STANDARD_ERROR,
		{ title: getSeasonsLabel(nba), role: "target" },
	];

	const toRow = ({
		digits,
		get,
		label,
		real = true,
		unit,
	}: {
		digits: number;
		get: (league: LeagueSeason) => number;
		label: string;
		real?: boolean;
		unit?: "%";
	}) => {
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

	return [
		{
			title: "League averages",
			subtitle: "per game",
			chart: "range",
			columns,
			rows: LEAGUE_METRICS.map(toRow),
		},
		{
			title: "Players",
			chart: "range",
			columns,
			rows: PLAYER_METRICS.map(toRow),
		},
		{
			title: "Teams",
			chart: "range",
			columns,
			rows: TEAM_METRICS.map((metric) =>
				toRow({ ...metric, real: !metric.label.includes("team ovr") }),
			),
		},
		{
			title: "How much players differ",
			subtitle: "SD, per 36 minutes",
			chart: "range",
			columns,
			rows: SPREAD_STATS.map((stat) =>
				toRow({ ...stat, get: (league) => getSpread(league, stat).sd }),
			),
		},
		{
			title: "Correlation with height",
			subtitle: "per 36 minutes",
			chart: "range",
			columns,
			rows: SPREAD_STATS.map((stat) =>
				toRow({
					...stat,
					digits: 2,
					get: (league) => getSpread(league, stat).hgt,
				}),
			),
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
				{ title: "90+ (%)" },
			],
			rows: [...RATINGS, "ovr"].map((rating) => {
				const row = getRatingsDistribution(players, rating);
				return {
					label: rating,
					digits: 1,
					values: [row.mean, row.sd, row.over80, row.over90],
				};
			}),
		},
	];
};

const typesSection = (
	nba: LeagueSeason[],
	leagues: LeagueSeason[],
): Section => {
	const { types, unlikeReal } = getTypeMetrics(nba, leagues);
	return {
		title: "Types of players",
		subtitle: "percent of real players with a similar player",
		chart: "axis",
		domain: [0, 100],
		columns: [
			{ title: "In random players", compare: true, role: "now" },
			{ title: "In other real players", role: "target" },
			{ title: "Number of real players" },
		],
		rows: [
			...types.map(({ label, n, random, real }) => ({
				label,
				digits: 0,
				values: [random, real, n],
			})),
			{
				label: "Random players who are not like any real player",
				digits: 0,
				values: [unlikeReal],
			},
		],
		notes: [
			`Real players are from ${getSeasonsLabel(nba)}. Random players are from ${leagues.length} seasons, so rare types are less likely to be found with fewer leagues.`,
		],
	};
};

const playoffsSection = (
	nba: NbaResult,
	results: PlayoffsResult[],
	series: SeriesResult[],
): Section => {
	const seasons = nba.seasons.filter(({ season }) => season >= 2014);
	const changes = results.map(getPlayoffChanges);
	const nbaChanges = seasons.map((league) =>
		getNbaPlayoffChanges(league, nba.playoffTeams[league.season]!),
	);
	const total = series.reduce((sum, result) => sum + result.total, 0);
	const better = series.reduce((sum, result) => sum + result.better, 0);
	const seriesPercent = (100 * better) / total;

	return {
		title: "Playoffs",
		subtitle: "change from the regular season, for the same matchups",
		chart: "range",
		columns: [
			NOW,
			STANDARD_ERROR,
			{ title: getSeasonsLabel(seasons), role: "target" },
		],
		rows: [
			...PLAYOFF_CHANGES.map(({ label, relative }, i) => {
				const values = changes.map((row) => row[i]!);
				const nbaValues = nbaChanges.map((row) => row[i]!);
				return {
					label,
					digits: 1,
					unit: relative ? ("%" as const) : undefined,
					sign: true,
					values: [mean(values), getStandardError(values), mean(nbaValues)],
					range: getRange(nbaValues),
				};
			}),
			{
				label: "Margin of better teams, vs regular season*",
				digits: 2,
				values: [
					getPlayoffMarginSlope(results),
					undefined,
					getNbaPlayoffMarginSlope(nba),
				],
			},
			{
				label: "Best of 7 won by the team with the better MOV*",
				digits: 0,
				unit: "%",
				values: [
					seriesPercent,
					Math.sqrt((seriesPercent * (100 - seriesPercent)) / total),
					getNbaSeriesPercent(nba),
				],
			},
		],
		notes: [
			`These use all seasons since ${nba.seasons[0]!.season} for the NBA. 1 means better teams win by as much as they would in the regular season.`,
		],
	};
};

const ratingsSection = (results: RatingResult[][]): Section => ({
	title: "Value of ratings",
	subtitle: "points per game if a whole team gets +10",
	chart: "axis",
	columns: [
		NOW,
		STANDARD_ERROR,
		{ title: "Predicted by ovr", compare: true, role: "target" },
	],
	rows: RATINGS.map((rating, i) => {
		const { margin, se } = getMargin(results[i]!);
		return {
			label: rating,
			digits: 1,
			sign: true,
			values: [
				margin,
				se,
				results[i]!.reduce((sum, row) => sum + row.expected, 0) /
					results[i]!.reduce((sum, row) => sum + row.numTeams, 0),
			],
		};
	}),
});

const lineupsSection = (results: MarginResult[][]): Section => ({
	title: "Unbalanced lineups",
	subtitle: "points per game, vs random teams with the same ovr",
	chart: "axis",
	columns: [NOW, STANDARD_ERROR],
	rows: LINEUPS.map((label, i) => {
		const { margin, se } = getMargin(results[i]!);
		return { label, digits: 1, sign: true, values: [margin, se] };
	}),
});

const realSection = (nba: NbaResult, results: RealResult[]): Section => {
	const row = getRealMetrics(nba, results);
	return {
		title: "Real teams and stars",
		subtitle: `${getSeasonsLabel(results)}, ${row.numTeams} teams`,
		columns: [NOW, { title: "Real" }],
		rows: [
			{ label: "Correlation with real offense", digits: 2, values: [row.off] },
			{ label: "Correlation with real defense", digits: 2, values: [row.def] },
			{ label: "Correlation with real MOV", digits: 2, values: [row.mov] },
			{
				label: "Best 5% of offenses, points per 100 above average",
				digits: 1,
				sign: true,
				values: [row.bestOff.sim, row.bestOff.real],
			},
			{
				label: "Best 5% of defenses, points per 100 above average",
				digits: 1,
				sign: true,
				values: [row.bestDef.sim, row.bestDef.real],
			},
			{
				label: `Average ovr rank of real top 10 players, 6'10" and up`,
				digits: 1,
				values: [row.rankTall],
			},
			{
				label: `Average ovr rank of real top 10 players, under 6'10"`,
				digits: 1,
				values: [row.rankOther],
			},
		],
		notes: ["Real top 10 is by the average of BPM, PER, and WS/48."],
	};
};

const options = parseOptions();
if (options.help) {
	console.log(HELP);
	process.exit(0);
}

const before: SavedRun | undefined =
	options.compare === undefined
		? undefined
		: JSON.parse(await readFile(getSavedPath(options.compare), "utf8"));

const settings: SavedRun["settings"] = {
	leagues: options.leagues,
	scale: options.scale,
	seed: options.seed,
	...(options.sections.has("careers")
		? { "career-leagues": options.careerLeagues, seasons: options.seasons }
		: {}),
};
const warnings: string[] = [];
if (before) {
	for (const [key, value] of Object.entries(settings)) {
		const oldValue = before.settings[key];
		if (oldValue !== undefined && oldValue !== value) {
			warnings.push(
				`the saved run used --${key} ${oldValue}, so some differences could be from that`,
			);
		}
	}
}

// The code loads some files relative to the root of the repo
process.chdir(root);

const startTime = performance.now();

const main = async (pool: Pool) => {
	const run = <T>(task: Task) => pool.run<T>(task);
	const has = (section: SectionName) => options.sections.has(section);
	const scale = (number: number) => {
		return Math.max(1, Math.round(options.scale * number));
	};
	const sections: Section[] = [];

	const nba = await run<NbaResult>({ type: "nba" });

	// Start with the slowest ones
	const nbaCareers = has("careers")
		? run<History>({ type: "nbaCareers" })
		: undefined;
	const careers = Array.from(
		{ length: has("careers") ? options.careerLeagues : 0 },
		(_, i) =>
			run<History>({
				type: "careers",
				seed: options.seed * 1000 + i,
				numSeasons: options.seasons,
			}),
	);

	const needSeasons = SECTIONS.some(
		(name) => name !== "real" && name !== "careers" && has(name),
	);
	const seasons = await Promise.all(
		Array.from({ length: needSeasons ? options.leagues : 0 }, (_, i) =>
			run<SeasonResult>({
				type: "season",
				seed: options.seed * 1000 + i,
				numGames: 82,
			}),
		),
	);
	const leagues = seasons.map((row) => row.league);

	// Queue everything up before waiting, so all the threads stay busy
	const seed = options.seed * 1000;
	const playoffs = has("playoffs")
		? seasons.map(({ players }, i) =>
				run<PlayoffsResult>({
					type: "playoffs",
					seed: seed + i,
					players,
					rounds: scale(4),
				}),
			)
		: [];
	const series = has("playoffs")
		? seasons.map(({ league, players, winp }, i) =>
				run<SeriesResult>({
					type: "series",
					seed: seed + i,
					players,
					mov: Object.fromEntries(league.teams.map((t) => [t.id, getMov(t)])),
					winp,
					reps: scale(5),
				}),
			)
		: [];
	const ratingLeagues = seasons.slice(0, 4);
	const ratings = has("ratings")
		? RATINGS.map((rating) =>
				ratingLeagues.map(({ players }, i) =>
					run<RatingResult>({
						type: "rating",
						seed: seed + i,
						players,
						rating,
						numPairs: scale(2000 / ratingLeagues.length),
					}),
				),
			)
		: [];
	const lineupPlayers = seasons.flatMap(({ players }) => players);
	const lineups = has("lineups")
		? LINEUPS.map((lineup) =>
				[0, 1].map((i) =>
					run<MarginResult>({
						type: "lineup",
						seed: seed + i,
						players: lineupPlayers,
						lineup,
						numTeams: scale(75),
						numGames: 16,
					}),
				),
			)
		: [];
	const real = has("real")
		? nba.seasons.map(({ season }) =>
				run<RealResult>({
					type: "real",
					seed: seed + season,
					season,
					rounds: scale(3),
				}),
			)
		: [];

	if (has("league")) {
		sections.push(...leagueSections(nba.seasons.slice(-5), seasons));
	}
	if (has("types")) {
		sections.push(
			typesSection(
				nba.seasons.filter(({ season }) => season >= 2015),
				leagues,
			),
		);
	}
	if (has("playoffs")) {
		sections.push(
			playoffsSection(
				nba,
				await Promise.all(playoffs),
				await Promise.all(series),
			),
		);
	}
	if (has("ratings")) {
		sections.push(
			ratingsSection(await Promise.all(ratings.map((row) => Promise.all(row)))),
		);
	}
	if (has("lineups")) {
		sections.push(
			lineupsSection(await Promise.all(lineups.map((row) => Promise.all(row)))),
		);
	}
	if (has("real")) {
		sections.push(realSection(nba, await Promise.all(real)));
	}

	if (nbaCareers) {
		sections.push(
			...getCareerSections(await nbaCareers, await Promise.all(careers)),
		);
	}

	if (options.save !== undefined) {
		const savedPath = getSavedPath(options.save);
		await writeFile(savedPath, JSON.stringify(toSavedRun(sections, settings)));
		console.log(`Saved to ${path.relative(root, savedPath)}`);
	}

	const seconds = Math.round((performance.now() - startTime) / 1000);
	const description = [
		new Date().toLocaleString("en-US", {
			dateStyle: "medium",
			timeStyle: "short",
		}),
		...(seasons.length > 0
			? [`${options.leagues} random players leagues`]
			: []),
		...(careers.length > 0
			? [
					`${careers.length} leagues with ${options.seasons} seasons for careers`,
				]
			: []),
		`scale ${options.scale}`,
		`seed ${options.seed}`,
		`${seconds} seconds`,
		...(options.compare === undefined
			? []
			: [`compared with "${options.compare}"`]),
	].join(" · ");
	await writeFile(
		HTML_PATH,
		toHtml({ before, description, sections, warnings }),
	);
	console.log(`Done in ${seconds} seconds\n${pathToFileURL(HTML_PATH).href}`);
};

await usePool(options.threads, main);
