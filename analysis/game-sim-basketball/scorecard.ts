import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { useBranch } from "./branch.ts";
import { getCareerSections } from "./careers.ts";
import {
	getLeagueSections,
	getRange,
	getSeasonsLabel,
	getStandardError,
	NOW,
	NUM_RECENT_SEASONS,
	STANDARD_ERROR,
} from "./league.ts";
import {
	getMov,
	getNbaPlayoffChanges,
	getNbaPlayoffMarginSlope,
	getNbaSeriesPercent,
	getPlayoffChanges,
	getPlayoffMarginSlope,
	getTypeMetrics,
	mean,
	PLAYOFF_CHANGES,
} from "./metrics.ts";
import { DEFAULT_NUM_THREADS, type Pool, root, usePool } from "./pool.ts";
import { getRealSections } from "./real.ts";
import { toHtml } from "./report.ts";
import {
	toSavedRun,
	type OtherRun,
	type SavedRun,
	type Section,
	type SectionGroup,
} from "./section.ts";
import type {
	Absences,
	History,
	LeagueSeason,
	MarginResult,
	NbaResult,
	PlayoffsResult,
	RatingResult,
	SeasonResult,
	SeriesResult,
	Task,
} from "./types.ts";

// Every scorecard is compared with the saved run of this branch, if there is one
const MASTER = "master";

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

// Before this the NBA was too different to compare with playoffs in the game
const FIRST_SEASON_PLAYOFFS = 1980;

// Twice as many as in a real season, so there's less luck
const NUM_GAMES_REAL = 164;

// League averages have a lot less luck than players and teams
const NUM_GAMES_REAL_AVERAGES = 40;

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

Writes the results to data-scorecard.html. If there is a saved run of the master
branch, everything is compared with that.

Sections (default is all of them except careers, because that's slower):
  league    Averages and distributions of all stats and ratings in random players
            leagues
  types     How many types of real players show up in random players leagues
  playoffs  What changes in the playoffs, and how often the better team wins
  ratings   Value of +10 in each rating
  lineups   Unbalanced lineups, like all PG or all C
  real      Every real season since 1947: best players, historical teams, and how
            similar stats are to real life
  careers   Career arcs, draft value, and teams over time, from playing many
            seasons of the actual game. Takes about 10 minutes
  all       All of them, including careers

Options:
  --save <name>     Save the results
  --compare <name>  Show the results of a saved run next to this one
  --branch <name>   Use the source code and data of another git branch or commit,
                    and only save the results, with the name of the branch. Do
                    this for master before the first time you run the scorecard
  --leagues <n>     Number of random players leagues (default 12)
  --scale <n>       Multiply the number of games in the other sections, like 0.2
                    for a quick look or 4 for less noise (default 1)
  --career-leagues <n>  Number of leagues in the careers section (default 4)
  --seasons <n>     Number of seasons in the careers section (default 50)
  --seed <n>        Use different random players (default 1)
  --threads <n>     Each one uses about 1 GB of memory in the careers section
                    (default is based on your CPU, up to 8)`;

const parseOptions = () => {
	const { positionals, values } = parseArgs({
		allowPositionals: true,
		options: {
			branch: { type: "string" },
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
		branch: values.branch,
		careerLeagues: parseNumber("career-leagues"),
		compare: values.compare,
		help: values.help,
		leagues: parseNumber("leagues"),

		// Branches can have names like abc/def
		save: values.save ?? values.branch?.replaceAll(/[^\w.-]+/g, "-"),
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

const filterSeasons = (nba: NbaResult, firstSeason: number): NbaResult => ({
	...nba,
	seasons: nba.seasons.filter(({ season }) => season >= firstSeason),
	series: nba.series.filter(({ season }) => season >= firstSeason),
});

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

const options = parseOptions();
if (options.help) {
	console.log(HELP);
	process.exit(0);
}

const readSavedRun = async (name: string): Promise<SavedRun> =>
	JSON.parse(await readFile(getSavedPath(name), "utf8"));

const otherRuns: OtherRun[] = [];
if (options.branch === undefined) {
	if (existsSync(getSavedPath(MASTER))) {
		otherRuns.push({ id: "master", run: await readSavedRun(MASTER) });
	} else {
		console.log(
			`There is no saved run of master to compare with. To make one: node analysis/game-sim-basketball/scorecard.ts all --branch ${MASTER}`,
		);
	}
	if (options.compare !== undefined && options.compare !== MASTER) {
		otherRuns.push({ id: "old", run: await readSavedRun(options.compare) });
	}
}

const settings: SavedRun["settings"] = {
	leagues: options.leagues,
	scale: options.scale,
	seed: options.seed,
	...(options.sections.has("careers")
		? { "career-leagues": options.careerLeagues, seasons: options.seasons }
		: {}),
};
const warnings: string[] = [];
for (const { id, run } of otherRuns) {
	for (const [key, value] of Object.entries(settings)) {
		const otherValue = run.settings[key];
		if (otherValue !== undefined && otherValue !== value) {
			warnings.push(
				`the saved run "${id === "master" ? MASTER : options.compare}" used --${key} ${otherValue}, so some differences could be from that`,
			);
		}
	}
}

const startTime = performance.now();

// commit is only for a run of another branch
const main = async (pool: Pool, commit?: string) => {
	const run = <T>(task: Task) => pool.run<T>(task);
	const has = (section: SectionName) => options.sections.has(section);
	const scale = (number: number) => {
		return Math.max(1, Math.round(options.scale * number));
	};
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
	const simRealSeasons = (absences: Absences, numGames: number) =>
		has("real")
			? nba.seasons.map((league) =>
					run<LeagueSeason>({
						type: "real",
						seed: seed + league.season,
						league,
						absences,
						settings: nba.settings[league.season]!,
						numGames: scale(numGames),
					}),
				)
			: [];
	const real = simRealSeasons("real", NUM_GAMES_REAL);
	const realAverages = simRealSeasons("game", NUM_GAMES_REAL_AVERAGES);

	const randomSections: Section[] = [];
	if (has("league")) {
		randomSections.push(
			...getLeagueSections(
				RATINGS,
				nba.seasons.slice(-NUM_RECENT_SEASONS),
				seasons,
			),
		);
	}
	if (has("types")) {
		randomSections.push(
			typesSection(
				nba.seasons.filter(({ season }) => season >= 2015),
				leagues,
			),
		);
	}
	if (has("playoffs")) {
		randomSections.push(
			playoffsSection(
				filterSeasons(nba, FIRST_SEASON_PLAYOFFS),
				await Promise.all(playoffs),
				await Promise.all(series),
			),
		);
	}
	if (has("ratings")) {
		randomSections.push(
			ratingsSection(await Promise.all(ratings.map((row) => Promise.all(row)))),
		);
	}
	if (has("lineups")) {
		randomSections.push(
			lineupsSection(await Promise.all(lineups.map((row) => Promise.all(row)))),
		);
	}

	const groups: SectionGroup[] = [
		{ title: "Random players leagues", sections: randomSections },
		{
			title: "Real players",
			sections: has("real")
				? getRealSections(
						nba,
						await Promise.all(real),
						await Promise.all(realAverages),
					)
				: [],
		},
		{
			title: "Many seasons of random players leagues",
			sections: nbaCareers
				? getCareerSections(await nbaCareers, await Promise.all(careers))
				: [],
		},
	].filter(({ sections }) => sections.length > 0);

	if (options.save !== undefined) {
		const savedPath = getSavedPath(options.save);
		await writeFile(
			savedPath,
			JSON.stringify(
				toSavedRun(
					groups.flatMap(({ sections }) => sections),
					settings,
					commit,
				),
			),
		);
		console.log(`Saved to ${path.relative(root, savedPath)}`);
	}

	const seconds = Math.round((performance.now() - startTime) / 1000);
	if (commit !== undefined) {
		console.log(
			`Done with ${options.branch} (${commit}) in ${seconds} seconds`,
		);
		return;
	}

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
		...otherRuns.map(({ id, run }) =>
			id === "master"
				? `compared with master${run.commit ? ` (${run.commit})` : ""}`
				: `compared with "${options.compare}"`,
		),
	].join(" · ");
	await writeFile(
		HTML_PATH,
		toHtml({ description, groups, otherRuns, warnings }),
	);
	console.log(`Done in ${seconds} seconds\n${pathToFileURL(HTML_PATH).href}`);
};

const run = async (sourceRoot: string, commit?: string) => {
	// The code loads some files relative to the root of the repo
	process.chdir(sourceRoot);
	await usePool(options.threads, (pool) => main(pool, commit), { sourceRoot });
	process.chdir(root);
};

await (options.branch === undefined
	? run(root)
	: useBranch(options.branch, run));
