import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { getLeaderMinutes, mean } from "./metrics.ts";
import { DEFAULT_NUM_THREADS, type Pool, root, usePool } from "./pool.ts";
import {
	FIRST_SEASON_THREE_POINTERS,
	hasThreePointers,
	presetsFile,
	readDefaultTendenciesSeason,
	realPlayersFile,
	type Settings,
	type TendencyFile,
} from "./tendencyFiles.ts";
import {
	TENDENCIES_STATS,
	type LeagueSeason,
	type NbaResult,
	type TendenciesResult,
	type TendenciesStats,
} from "./types.ts";

const HELP = `Usage: node analysis/game-sim-basketball/tendencies.ts [seasons] [options]

Finds the settings in the Tendencies category that make leagues match the NBA,
for every season. By default that's for random players leagues, and the results
are written to ${presetsFile.path}

With --real, it's for real players leagues, with the players from that season.
Those results are written to ${realPlayersFile.path}

The newest season only works with --real, because those are also the default
settings for random players leagues.

Run this after changing anything in the game sim, progs, or player generation
that affects league averages. Also run it with --real after changing the
ratings of real players.

Seasons can be like 2027 or 1980-1989. The default is all of them. If it's not
all of them, then the other seasons stay the same.

Options:
  --real         Use real players
  --dry-run      Show the results, but don't write the file
  --scale <n>    Multiply the number of games, like 0.1 for a quick look
                 (default 1)
  --seed <n>     Use different random numbers (default 1)
  --threads <n>  Default is based on your CPU, up to 8`;

const FIRST_SEASON = 1947;

// Every step sims some games for each season, and then changes the settings based on how far off the results are. Smaller changes at the end are to average out luck.
const STEPS = [1, 1, 1, 0.8, 0.6, 0.5, 0.4, 0.3];

// Per step, and games are for each team. Random players are different in every league, so they need a lot of leagues.
const RANDOM_LEAGUES = 10;
const RANDOM_GAMES = 7;
const REAL_GAMES = 50;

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

// The NBA didn't keep track of minutes before this
const FIRST_SEASON_MINUTES = 1952;

// Teams who never shoot 3s on purpose still take about this many per game, when time is running out
const DESPERATION_THREES = 1;

type Tendency = {
	key: string;
	digits: number;

	// The setting should make this the same in the sim and the NBA
	get: (stats: TendenciesResult) => number;

	// How many percent does that change when the setting changes by 1%? This doesn't have to be exact, because there are many steps.
	getEffect?: (stats: TendenciesResult) => number;

	// The NBA didn't keep track of some stats at first. Use the average setting from the first few seasons for everything before that.
	firstSeason?: number;
	averageSeasons?: number;

	// Only find this with real players, and then use the same setting for random players
	onlyReal?: boolean;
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
	{
		key: "fatigueFactor",
		digits: 3,
		get: (stats) => stats.leaderMinutes,
		// The more someone already plays, the less it matters
		getEffect: (stats) =>
			-Math.max(0.05, 0.17 - 0.015 * (stats.leaderMinutes - 36)),
		firstSeason: FIRST_SEASON_MINUTES,
		averageSeasons: 3,
		// There are too few games in RANDOM_GAMES to know who the leaders are
		onlyReal: true,
	},
];

const getDefaults = (): Settings =>
	Object.fromEntries(
		TENDENCIES.map(({ key }) => [key, key === "pace" ? 100 : 1]),
	);

const addStats = (total: TendenciesStats, stats: Partial<TendenciesStats>) => {
	for (const key of TENDENCIES_STATS) {
		total[key] += stats[key] ?? 0;
	}
};

const emptyStats = () =>
	Object.fromEntries(
		TENDENCIES_STATS.map((key) => [key, 0]),
	) as TendenciesStats;

type PlayerRow = {
	abbrev: string;
	gp: number;
	min?: number;
	playoffs?: boolean;
	season: number;
};

// League totals for every season that's over
const loadNba = async () => {
	const files: {
		stats: Record<string, PlayerRow[]>;
		teamStats: Record<string, Record<string, any>>;
	}[] = await Promise.all(
		["past", "current"].map(async (name) =>
			JSON.parse(
				await readFile(
					path.join(root, `data/real-player-stats-${name}.basketball.json`),
					"utf8",
				),
			),
		),
	);
	const playerRows = Map.groupBy(
		files
			.flatMap(({ stats }) => Object.values(stats).flat())
			.filter((row) => !row.playoffs),
		(row) => row.season,
	);

	const output = new Map<number, TendenciesResult>();
	for (const { teamStats } of files) {
		for (const [season, teams] of Object.entries(teamStats)) {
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
			output.set(Number(season), {
				...stats,
				leaderMinutes: getLeaderMinutes(
					playerRows
						.get(Number(season))!
						// In 1955 there was a team that folded
						.filter(({ abbrev }) => teams[abbrev] !== undefined)
						.map(({ abbrev, gp, min }) => ({
							gp,
							min: min ?? 0,
							teamGp: teams[abbrev].regularSeason.gp,
						})),
					rows.length,
				),
			});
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

const { positionals, values: args } = parseArgs({
	allowPositionals: true,
	options: {
		"dry-run": { type: "boolean" },
		help: { type: "boolean" },
		real: { type: "boolean" },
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

// Who plays in these leagues, and where to put the results
type League = {
	file: TendencyFile;
	lastSeason: number;

	// Settings that are already known, so they don't change here
	known: Map<number, Settings>;

	simulate: (
		season: number,
		settings: Record<string, unknown>,
		step: number,
	) => Promise<TendenciesResult[]>;
};

const getSeed = (step: number, i: number) =>
	10_000 * Number(args.seed) + 100 * step + i;

const scaleUp = (value: number) => Math.ceil(value * Number(args.scale));

const randomPlayersLeague = async (pool: Pool): Promise<League> => ({
	file: presetsFile,
	lastSeason: (await readDefaultTendenciesSeason()) - 1,
	known: new Map(
		Array.from(await realPlayersFile.read(), ([season, settings]) => [
			season,
			Object.fromEntries(
				TENDENCIES.filter(({ onlyReal }) => onlyReal).map(({ key }) => [
					key,
					settings[key]!,
				]),
			),
		]),
	),
	simulate: (_season, settings, step) =>
		Promise.all(
			Array.from({ length: scaleUp(RANDOM_LEAGUES) }, (_, i) =>
				pool.run<TendenciesResult>({
					type: "tendencies",
					// Same random players every season
					seed: getSeed(step, i),
					numGames: RANDOM_GAMES,
					settings,
				}),
			),
		),
});

const realPlayersLeague = async (pool: Pool): Promise<League> => {
	const nba = await pool.run<NbaResult>({ type: "nba" });
	const leagues = new Map(
		nba.seasons.map((league): [number, LeagueSeason] => [
			league.season,
			league,
		]),
	);
	return {
		file: realPlayersFile,
		lastSeason: Infinity,
		known: new Map(),
		simulate: async (season, settings, step) => [
			await pool.run<TendenciesResult>({
				type: "tendencies",
				seed: getSeed(step, 0),
				numGames: scaleUp(REAL_GAMES),
				settings,
				league: leagues.get(season)!,
			}),
		],
	};
};

const main = async (pool: Pool) => {
	const nba = await loadNba();

	const league = args.real
		? await realPlayersLeague(pool)
		: await randomPlayersLeague(pool);
	const { file, known, lastSeason } = league;
	const seasons = parseSeasons(
		[...nba.keys()].filter(
			(season) => season >= FIRST_SEASON && season <= lastSeason,
		),
	).toSorted((a, b) => b - a);
	if (!(await file.exists())) {
		throw new Error(`${file.path} was not found`);
	}
	const previous = await file.read();

	const settings = new Map<number, Settings>(
		seasons.map(
			(season) => [season, { ...getDefaults(), ...known.get(season) }] as const,
		),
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
				if (season < firstSeason && known.get(season)?.[key] === undefined) {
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
		const results = await league.simulate(
			season,
			{
				...roundSettings(settings.get(season)!),
				...getOtherSettings(season),
			},
			step,
		);
		const stats = emptyStats();
		for (const result of results) {
			addStats(stats, result);
		}
		return {
			...stats,
			leaderMinutes: mean(results.map((result) => result.leaderMinutes)),
		};
	};

	for (const [step, size] of STEPS.entries()) {
		fillMissing();
		await Promise.all(
			seasons.map(async (season) => {
				const stats = await simulate(season, step);
				const row = settings.get(season)!;
				for (const { firstSeason, get, getEffect, key } of TENDENCIES) {
					if (
						(firstSeason !== undefined && season < firstSeason) ||
						known.get(season)?.[key] !== undefined
					) {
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

	const show = (stats: TendenciesResult) => {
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
			stats.leaderMinutes.toFixed(1).padStart(5),
		].join(" ");
	};
	console.log(
		"               PTS   FGA   2P%   3PA   3P%   FTA   ORB   AST   TOV   STL   BLK    PF   MIN",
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

	console.log(`\n${Object.keys(rows[0]![1]).join(" ")}`);
	for (const [season, row] of rows) {
		console.log(season, Object.values(row).join(" "));
	}

	if (!args["dry-run"]) {
		await file.write(rows);
		console.log(`\nWrote ${file.path}`);
		if (file.nextStep) {
			console.log(file.nextStep);
		}
	}
};

if (args.help) {
	console.log(HELP);
} else {
	await usePool(Number(args.threads), main);
}
