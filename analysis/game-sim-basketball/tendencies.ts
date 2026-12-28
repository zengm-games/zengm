import { access, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { mean } from "./metrics.ts";
import { DEFAULT_NUM_THREADS, type Pool, root, usePool } from "./pool.ts";
import {
	TENDENCIES_STATS,
	type TendenciesResult,
	type TendenciesStats,
} from "./types.ts";

const HELP = `Usage: node analysis/game-sim-basketball/tendencies.ts [seasons] [options]

Finds the settings in the Tendencies category that make random players leagues
match the NBA, for every season. The results are written to:

- src/ui/views/Settings/gameSimPresets.ts
- ../bbgm-rosters/manual/play-style-adjustments.csv

Run this after changing anything in the game sim, progs, or player generation
that affects league averages. First make sure that the default settings are
still similar to recent NBA seasons (see scorecard.ts), and then run this.

Seasons can be like 2027 or 1980-1989. The default is all of them. If it's not
all of them, then the other seasons stay the same.

Options:
  --dry-run      Show the results, but don't write the files
  --scale <n>    Multiply the number of games, like 0.1 for a quick look
                 (default 1)
  --seed <n>     Use different random players (default 1)
  --threads <n>  Default is based on your CPU, up to 8`;

const FIRST_SEASON = 1947;
const FIRST_SEASON_THREE_POINTERS = 1980;

// Every step sims this many random players leagues for each season, and then changes the settings based on how far off the results are. Smaller changes at the end are to average out luck.
const STEPS = [1, 1, 1, 0.8, 0.6, 0.5, 0.4, 0.3];
const LEAGUES_PER_STEP = 10;
const GAMES_PER_LEAGUE = 100;

const BONUS_FOULS: { firstSeason: number; value: number[] }[] = [
	{ firstSeason: 1947, value: [100, 100, 100] },
	{ firstSeason: 1955, value: [6, 6, 6] },
	{ firstSeason: 1967, value: [5, 4, 2] },
];

// What percent of 2 pointers are from 10+ feet? This is from the shot locations on https://www.basketball-reference.com/leagues/NBA_2026.html
const MID_RANGE_PERCENT: Record<number, number> = {
	1998: 44.7,
	1999: 45.4,
	2000: 46.7,
	2001: 47.0,
	2002: 46.8,
	2003: 46.7,
	2004: 45.5,
	2005: 45.4,
	2006: 44.5,
	2007: 43.5,
	2008: 44.5,
	2009: 43.6,
	2010: 42.2,
	2011: 41.6,
	2012: 41.1,
	2013: 39.6,
	2014: 38.5,
	2015: 38.0,
	2016: 37.1,
	2017: 35.2,
	2018: 34.1,
	2019: 29.3,
	2020: 27.6,
	2021: 27.6,
	2022: 27.3,
	2023: 25.9,
	2024: 25.5,
	2025: 24.0,
	2026: 24.6,
};

// There are no shot locations before 1997, and the ones from 1997 look wrong. It was about the same every year for a while after that, so assume it was like that before too.
const getMidRangePercent = (season: number) => {
	const percent = MID_RANGE_PERCENT[season];
	if (percent !== undefined) {
		return percent;
	}

	const seasons = Object.keys(MID_RANGE_PERCENT).map(Number);
	if (season < Math.min(...seasons)) {
		return mean(
			seasons.slice(0, 10).map((season2) => MID_RANGE_PERCENT[season2]!),
		);
	}

	const lastSeason = Math.max(...seasons);
	console.log(
		`Add ${season} to MID_RANGE_PERCENT! For now, using ${lastSeason} for ${season}.`,
	);
	return MID_RANGE_PERCENT[lastSeason]!;
};

// Teams who never shoot 3s on purpose still take about this many per game, when time is running out
const DESPERATION_THREES = 1;

type Tendency = {
	key: string;
	digits: number;

	// The setting should make this the same in the sim and the NBA
	get: (stats: TendenciesStats) => number;

	// How many percent does that change when the setting changes by 1%? This doesn't have to be exact, because there are many steps.
	getEffect?: (stats: TendenciesStats) => number;

	// The NBA didn't keep track of some stats at first. Use the average setting from the first few seasons for everything before that.
	firstSeason?: number;
	averageSeasons?: number;
};

const TENDENCIES: Tendency[] = [
	{
		key: "pace",
		digits: 1,
		get: (stats) => stats.fga / stats.gp,
	},
	{
		key: "threePointTendencyFactor",
		digits: 3,
		get: (stats) => stats.tpa / stats.fga,
		getEffect: (stats) =>
			Math.max(0.2, 1 - DESPERATION_THREES / (stats.tpa / stats.gp)),
		firstSeason: FIRST_SEASON_THREE_POINTERS,
	},
	{
		key: "midRangeTendencyFactor",
		digits: 3,
		get: (stats) => stats.fgaMidRange / (stats.fga - stats.tpa),
	},
	{
		key: "threePointAccuracyFactor",
		digits: 3,
		get: (stats) => stats.tp / stats.tpa,
		getEffect: () => 1.2,
		firstSeason: FIRST_SEASON_THREE_POINTERS,
		averageSeasons: 5,
	},
	{
		key: "twoPointAccuracyFactor",
		digits: 3,
		get: (stats) => (stats.fg - stats.tp) / (stats.fga - stats.tpa),
		getEffect: () => 1.45,
	},
	{
		key: "ftAccuracyFactor",
		digits: 3,
		get: (stats) => stats.ft / stats.fta,
	},
	{
		key: "blockFactor",
		digits: 3,
		get: (stats) => stats.blk / stats.fga,
		firstSeason: 1974,
		averageSeasons: 3,
	},
	{
		key: "stealFactor",
		digits: 3,
		get: (stats) => stats.stl / stats.tov,
		firstSeason: 1974,
		averageSeasons: 3,
	},
	{
		key: "turnoverFactor",
		digits: 3,
		get: (stats) => stats.tov / stats.gp,
		firstSeason: 1971,
		averageSeasons: 3,
	},
	{
		key: "orbFactor",
		digits: 3,
		get: (stats) => stats.orb / (stats.orb + stats.drb),
		// This setting actually divides the probability of a defensive rebound
		getEffect: (stats) => stats.drb / stats.orb,
		firstSeason: 1974,
		averageSeasons: 3,
	},
	{
		key: "foulRateFactor",
		digits: 3,
		get: (stats) => stats.fta / stats.fga,
	},
	{
		key: "assistFactor",
		digits: 3,
		get: (stats) => stats.ast / stats.fg,
	},
];

type Settings = Record<string, number>;

const getDefaults = (): Settings =>
	Object.fromEntries(
		TENDENCIES.map(({ key }) => [key, key === "pace" ? 100 : 1]),
	);

const hasThreePointers = (season: number) =>
	season >= FIRST_SEASON_THREE_POINTERS;

const addStats = (total: TendenciesStats, stats: Partial<TendenciesStats>) => {
	for (const key of TENDENCIES_STATS) {
		total[key] += stats[key] ?? 0;
	}
};

const emptyStats = () =>
	Object.fromEntries(
		TENDENCIES_STATS.map((key) => [key, 0]),
	) as TendenciesStats;

// League totals for every season that's over
const loadNba = async () => {
	const output = new Map<number, TendenciesStats>();
	for (const name of ["past", "current"]) {
		const { teamStats } = JSON.parse(
			await readFile(
				path.join(root, `data/real-player-stats-${name}.basketball.json`),
				"utf8",
			),
		);
		for (const [season, teams] of Object.entries<Record<string, any>>(
			teamStats,
		)) {
			const rows = Object.values(teams);
			if (rows.every((row) => !row.playoffs)) {
				continue;
			}
			const stats = emptyStats();
			for (const row of rows) {
				addStats(stats, row.regularSeason);
			}
			stats.fgaMidRange =
				(getMidRangePercent(Number(season)) / 100) * (stats.fga - stats.tpa);
			output.set(Number(season), stats);
		}
	}
	return output;
};

const round = (value: number, digits: number) => Number(value.toFixed(digits));

const roundSettings = (settings: Settings) =>
	Object.fromEntries(
		TENDENCIES.map(({ digits, key }) => [key, round(settings[key]!, digits)]),
	);

// Settings that aren't tendencies, but still are different in old seasons
const getOtherSettings = (season: number) => ({
	threePointers: hasThreePointers(season),
	foulsUntilBonus: BONUS_FOULS.findLast((row) => row.firstSeason <= season)!
		.value,
});

const PRESETS_PATH = "src/ui/views/Settings/gameSimPresets.ts";
const CSV_PATH = "../bbgm-rosters/manual/play-style-adjustments.csv";

const parseCsv = (csv: string) => {
	const [header, ...rows] = csv
		.trim()
		.split(/\r?\n/)
		.map((row) => row.split(","));
	return new Map(
		rows.map((row) => {
			const settings = getDefaults();
			for (const [i, key] of header!.entries()) {
				if (Object.hasOwn(settings, key)) {
					settings[key] = Number(row[i]);
				}
			}
			return [Number(row[0]), settings];
		}),
	);
};

const toCsv = (rows: [number, Settings][]) => {
	const keys = TENDENCIES.map(({ key }) => key);
	const [pace, ...others] = keys;
	return `${[
		["Season", pace, "threePointers", ...others],
		...rows.map(([season, settings]) => [
			season,
			settings[pace!],
			hasThreePointers(season) ? "TRUE" : "FALSE",
			...others.map((key) => settings[key]),
		]),
	]
		.map((row) => row.join(","))
		.join("\n")}\n`;
};

const toPresets = (
	rows: [number, Settings][],
) => `// This is generated by analysis/game-sim-basketball/tendencies.ts, along with play-style-adjustments.csv in bbgm-rosters.
// This used to include the threePointers setting, but since now that is in Game Simulation rather than Tendencies, it's not here anymore. Same with other various settings that change over time in real players leagues.
const gameSimPresets =
	__SPORT === "basketball"
		? {
${rows
	.map(
		([season, settings]) =>
			`				${season}: {\n${Object.entries(settings)
				.map(([key, value]) => `					${key}: ${value},\n`)
				.join("")}				},\n`,
	)
	.join("")}			}
		: undefined;

export default gameSimPresets;
`;

const exists = async (filePath: string) => {
	try {
		await access(filePath);
		return true;
	} catch {
		return false;
	}
};

const { positionals, values: args } = parseArgs({
	allowPositionals: true,
	options: {
		"dry-run": { type: "boolean" },
		help: { type: "boolean" },
		scale: { type: "string", default: "1" },
		seed: { type: "string", default: "1" },
		threads: { type: "string", default: String(DEFAULT_NUM_THREADS) },
	},
});

const parseSeasons = (nbaSeasons: number[]) => {
	if (positionals.length === 0) {
		return nbaSeasons;
	}
	return positionals.flatMap((text) => {
		const [first, last = first] = text.split("-").map(Number);
		const seasons = nbaSeasons.filter(
			(season) => season >= first! && season <= last!,
		);
		if (seasons.length === 0) {
			throw new Error(`No completed NBA seasons found for "${text}"`);
		}
		return seasons;
	});
};

const main = async (pool: Pool) => {
	const nba = await loadNba();
	const seasons = parseSeasons(
		[...nba.keys()].filter((season) => season >= FIRST_SEASON),
	).toSorted((a, b) => b - a);

	const csvPath = path.join(root, CSV_PATH);
	const hasCsv = await exists(csvPath);
	const previous = hasCsv
		? parseCsv(await readFile(csvPath, "utf8"))
		: new Map<number, Settings>();
	if (!hasCsv && positionals.length > 0 && !args["dry-run"]) {
		throw new Error(
			`Can't update just some seasons, because ${CSV_PATH} was not found`,
		);
	}

	const settings = new Map(
		seasons.map((season) => [season, getDefaults()] as const),
	);

	// For seasons when the NBA didn't have some stats, use the settings from the first seasons that did
	const fillMissing = () => {
		for (const { averageSeasons = 1, firstSeason, key } of TENDENCIES) {
			if (firstSeason === undefined) {
				continue;
			}
			const values = Array.from({ length: averageSeasons }, (_, i) => {
				const season = firstSeason + i;
				return (settings.get(season) ?? previous.get(season))?.[key];
			}).filter((value) => value !== undefined);
			for (const season of seasons) {
				if (season < firstSeason) {
					settings.get(season)![key] =
						key === "threePointTendencyFactor"
							? 0
							: values.length > 0
								? mean(values)
								: 1;
				}
			}
		}
	};

	const simulate = async (season: number, step: number) => {
		const results = await Promise.all(
			Array.from(
				{ length: Math.ceil(LEAGUES_PER_STEP * Number(args.scale)) },
				(_, i) =>
					pool.run<TendenciesResult>({
						type: "tendencies",
						// Same random players every season
						seed: 10_000 * Number(args.seed) + 100 * step + i,
						numGames: GAMES_PER_LEAGUE,
						settings: {
							...roundSettings(settings.get(season)!),
							...getOtherSettings(season),
						},
					}),
			),
		);
		const stats = emptyStats();
		for (const result of results) {
			addStats(stats, result);
		}
		return stats;
	};

	for (const [step, size] of STEPS.entries()) {
		fillMissing();
		await Promise.all(
			seasons.map(async (season) => {
				const stats = await simulate(season, step);
				const row = settings.get(season)!;
				for (const { firstSeason, get, getEffect, key } of TENDENCIES) {
					if (firstSeason !== undefined && season < firstSeason) {
						continue;
					}
					const effect = getEffect?.(stats) ?? 1;
					const ratio = get(nba.get(season)!) / get(stats);
					row[key]! *= ratio ** (size / effect);
				}
			}),
		);
	}
	fillMissing();

	const show = (stats: TendenciesStats) => {
		const perGame = (key: keyof TendenciesStats) =>
			(stats[key] / stats.gp).toFixed(1).padStart(5);
		const percent = (value: number) => (100 * value).toFixed(1).padStart(5);
		return [
			perGame("pts"),
			perGame("fga"),
			percent((stats.fg - stats.tp) / (stats.fga - stats.tpa)),
			perGame("tpa"),
			stats.tpa > 0 ? percent(stats.tp / stats.tpa) : "     ",
			perGame("fta"),
			perGame("orb"),
			perGame("ast"),
			perGame("tov"),
			perGame("stl"),
			perGame("blk"),
			perGame("pf"),
		].join(" ");
	};
	console.log(
		"               PTS   FGA   2P%   3PA   3P%   FTA   ORB   AST   TOV   STL   BLK    PF",
	);
	const finalStats = await Promise.all(
		seasons.map((season) => simulate(season, STEPS.length)),
	);
	for (const [i, season] of seasons.entries()) {
		console.log(`${season}  Sim  ${show(finalStats[i]!)}`);
		console.log(`      NBA  ${show(nba.get(season)!)}`);
	}

	const rows = [
		...new Map([
			...previous,
			...seasons.map(
				(season) => [season, roundSettings(settings.get(season)!)] as const,
			),
		]),
	].toSorted((a, b) => b[0] - a[0]);

	const csv = toCsv(rows);
	console.log(`\n${csv}`);

	if (!args["dry-run"]) {
		await writeFile(path.join(root, PRESETS_PATH), toPresets(rows));
		console.log(`Wrote ${PRESETS_PATH}`);
		if (hasCsv) {
			await writeFile(csvPath, csv);
			console.log(
				`Wrote ${CSV_PATH}. Now run the scripts in bbgm-rosters to update the files in the data folder.`,
			);
		} else {
			console.log(
				`${CSV_PATH} was not found, so put the settings above in there yourself`,
			);
		}
	}
};

if (args.help) {
	console.log(HELP);
} else {
	await usePool(Number(args.threads), main);
}
