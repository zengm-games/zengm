import {
	correlation,
	getAverageByPick,
	mean,
	NUM_PICKS,
	percent,
	quantile,
	sd,
	sum,
} from "./metrics.ts";
import type { Section, SeriesChart } from "./section.ts";
import type { Career, CareerSeason, History } from "./types.ts";

// Players who play this much in a season are "regulars"
const REGULAR_MINUTES = 1000;

// BPM is too noisy below this
const MIN_MINUTES_BPM = 500;

// The best players in each draft class, by career VORP
const STARS_PER_CLASS = 2;

// How long to wait after the draft until careers are basically over
const CAREER_LENGTH = 18;

// Real players, starting with the first 2 round draft and ending when their careers are basically over
const NBA_DRAFTS: [number, number] = [1989, 2008];
const NUM_NBA_SEASONS = 20;

// When a random players league is created, players have no history. By this season, almost all of those players are gone.
const NUM_SEASONS_SKIP = 15;

// Career metrics are calculated for this many draft classes at a time, so there is something to compare
const DRAFTS_PER_GROUP = 5;

const CHART_AGES = Array.from({ length: 22 }, (_, i) => 19 + i);

type Range = [number, number];

const isBetween = (value: number, [low, high]: Range) =>
	value >= low && value <= high;

const range = (start: number, end: number) =>
	Array.from({ length: Math.max(0, end - start + 1) }, (_, i) => start + i);

const splitRange = ([start, end]: Range, size: number): Range[] =>
	range(0, Math.floor((end - start + 1) / size) - 1).map((i) => [
		start + i * size,
		start + (i + 1) * size - 1,
	]);

// Drafts in random players leagues where careers are basically over
const getDrafts = (history: History): Range => [
	history.firstSeason,
	history.lastSeason - CAREER_LENGTH,
];

const getCareerVorp = (career: Career) =>
	sum(career.seasons.map((row) => row.vorp));

const getClasses = (history: History, drafts: Range) =>
	history.careers.filter((career) => isBetween(career.draftYear, drafts));

const getNumDrafts = ([start, end]: Range) => end - start + 1;

// start and end are ranks per draft class, so 1 and 2 means the best 2 players per draft class
const getRanked = (
	careers: Career[],
	numDrafts: number,
	start: number,
	end: number,
) => {
	return careers
		.toSorted((a, b) => getCareerVorp(b) - getCareerVorp(a))
		.slice((start - 1) * numDrafts, end * numDrafts);
};

const getStars = (history: History, drafts: Range) =>
	getRanked(
		getClasses(history, drafts),
		getNumDrafts(drafts),
		1,
		STARS_PER_CLASS,
	);

const isRegular = (row: CareerSeason) => row.min >= REGULAR_MINUTES;

const getNumRegularSeasons = (career: Career) =>
	career.seasons.filter(isRegular).length;

const getAverageBpm = (rows: CareerSeason[]) =>
	sum(rows.map((row) => row.bpm * row.min)) / sum(rows.map((row) => row.min));

const getBestSeason = (career: Career) =>
	career.seasons.reduce((best, row) => (row.vorp > best.vorp ? row : best));

const isBust = (career: Career) =>
	!career.seasons.some((row) => isRegular(row) && row.bpm >= 0);

// Regulars at ages 26 to 28 with similar BPM, and how old they were in their last season as a regular
const getLastAges = (careers: Career[], bpm: Range) => {
	const ages: number[] = [];
	for (const { seasons } of careers) {
		const prime = seasons.filter((row) => isBetween(row.age, [26, 28]));
		if (
			sum(prime.map((row) => row.min)) >= 4.5 * REGULAR_MINUTES &&
			isBetween(getAverageBpm(prime), bpm)
		) {
			ages.push(
				Math.max(...seasons.filter(isRegular).map((row) => row.age), 28),
			);
		}
	}
	return ages;
};

// Changes in BPM for players who were regulars at both ages
const getBpmPairs = (careers: Career[], age: number, age2: number) => {
	const pairs: [number, number][] = [];
	for (const { seasons } of careers) {
		const row = seasons.find((row) => row.age === age);
		const row2 = seasons.find((row) => row.age === age2);
		if (row && row2 && isRegular(row) && isRegular(row2)) {
			pairs.push([row.bpm, row2.bpm]);
		}
	}
	return pairs;
};

type Metric = {
	label: string;
	digits: number;
	unit?: "%";
	get: (history: History, range: Range) => number;
};

const CAREER_METRICS: Metric[] = [
	{
		label: "Stars, age of best season",
		digits: 1,
		get: (history, drafts) =>
			mean(getStars(history, drafts).map((row) => getBestSeason(row).age)),
	},
	{
		label: "Stars, SD of age of best season",
		digits: 1,
		get: (history, drafts) =>
			sd(getStars(history, drafts).map((row) => getBestSeason(row).age)),
	},
	...[1, 2, 3].map((year) => ({
		label: `Stars, above average in year ${year}`,
		digits: 0,
		unit: "%" as const,
		get: (history: History, drafts: Range) =>
			percent(getStars(history, drafts), ({ draftYear, seasons }) => {
				const row = seasons.find((row) => row.season === draftYear + year);
				return row !== undefined && row.min >= MIN_MINUTES_BPM && row.bpm >= 0;
			}),
	})),
	{
		label: "Good at 26-28, median age of last season as a regular",
		digits: 1,
		get: (history, drafts) =>
			quantile(getLastAges(getClasses(history, drafts), [0, 100]), 0.5),
	},
	{
		label: "Good at 26-28, SD of age of last season as a regular",
		digits: 1,
		get: (history, drafts) =>
			sd(getLastAges(getClasses(history, drafts), [0, 100])),
	},
	...[1, 5, 10, 15].map((num) => ({
		label: `Players with ${num}+ season${num === 1 ? "" : "s"} as a regular, per draft`,
		digits: 1,
		get: (history: History, drafts: Range) =>
			getClasses(history, drafts).filter(
				(career) => getNumRegularSeasons(career) >= num,
			).length / getNumDrafts(drafts),
	})),
	...[
		[22, 24],
		[24, 27],
		[28, 31],
	].map(([age, age2]) => ({
		label: `SD of change in BPM, age ${age} to ${age2}`,
		digits: 1,
		get: (history: History, drafts: Range) =>
			sd(
				getBpmPairs(getClasses(history, drafts), age!, age2!).map(
					([bpm, bpm2]) => bpm2 - bpm,
				),
			),
	})),
	{
		label: "Correlation of BPM at age 22 and 27",
		digits: 2,
		get: (history, drafts) => {
			const pairs = getBpmPairs(getClasses(history, drafts), 22, 27);
			return correlation(
				pairs.map((row) => row[0]),
				pairs.map((row) => row[1]),
			);
		},
	},
	{
		label: `Best career VORP in ${DRAFTS_PER_GROUP} drafts`,
		digits: 0,
		get: (history, drafts) =>
			Math.max(...getClasses(history, drafts).map(getCareerVorp)),
	},
];

const DRAFT_METRICS: Metric[] = [
	{
		label: "Stars who were top 5 picks",
		digits: 0,
		unit: "%",
		get: (history, drafts) =>
			percent(getStars(history, drafts), ({ pick }) => (pick ?? 99) <= 5),
	},
	{
		label: "Stars picked after 14 or undrafted",
		digits: 0,
		unit: "%",
		get: (history, drafts) =>
			percent(getStars(history, drafts), ({ pick }) => (pick ?? 99) > 14),
	},
	{
		label: "#1 picks who become stars",
		digits: 0,
		unit: "%",
		get: (history, drafts) => {
			const stars = getStars(history, drafts);
			return percent(
				getClasses(history, drafts).filter(({ pick }) => pick === 1),
				(career) => stars.includes(career),
			);
		},
	},
	{
		label: "Best player in the draft was picked #1",
		digits: 0,
		unit: "%",
		get: (history, drafts) =>
			percent(range(...drafts), (draftYear) => {
				const careers = getClasses(history, [draftYear, draftYear]);
				return getRanked(careers, 1, 1, 1)[0]!.pick === 1;
			}),
	},
	{
		label: "Top 5 picks who are never an above average regular",
		digits: 0,
		unit: "%",
		get: (history, drafts) =>
			percent(
				getClasses(history, drafts).filter(({ pick }) => (pick ?? 99) <= 5),
				isBust,
			),
	},
	{
		label: "First round picks after 14 who are regulars for 5+ seasons",
		digits: 0,
		unit: "%",
		get: (history, drafts) =>
			percent(
				getClasses(history, drafts).filter(({ pick }) =>
					isBetween(pick ?? 99, [15, 30]),
				),
				(career) => getNumRegularSeasons(career) >= 5,
			),
	},
	{
		label:
			"Second round picks and undrafted players who are regulars for 5+ seasons, per draft",
		digits: 1,
		get: (history, drafts) =>
			getClasses(history, drafts).filter(
				(career) =>
					(career.pick ?? 99) > 30 && getNumRegularSeasons(career) >= 5,
			).length / getNumDrafts(drafts),
	},
];

type SeasonPlayer = CareerSeason & { career: Career };

const seasonPlayersCache = new WeakMap<History, Map<number, SeasonPlayer[]>>();
const getSeasonPlayers = (history: History, season: number) => {
	let seasons = seasonPlayersCache.get(history);
	if (!seasons) {
		seasons = new Map();
		for (const career of history.careers) {
			for (const row of career.seasons) {
				const players = seasons.get(row.season) ?? [];
				players.push({ ...row, career });
				seasons.set(row.season, players);
			}
		}
		seasonPlayersCache.set(history, seasons);
	}
	return seasons.get(season) ?? [];
};

const isRookie = (p: SeasonPlayer) => p.season === p.career.seasons[0]!.season;

const getMinutesPercent = (
	players: SeasonPlayer[],
	filter: (p: SeasonPlayer) => boolean,
) =>
	(100 * sum(players.filter(filter).map((p) => p.min))) /
	sum(players.map((p) => p.min));

const getTopPlayers = (players: SeasonPlayer[], num: number) =>
	players.toSorted((a, b) => b.vorp - a.vorp).slice(0, num);

const getTeams = (history: History, season: number) =>
	history.teams.filter((t) => t.season === season);

const getMovCorrelation = (
	history: History,
	season: number,
	yearsAgo: number,
) => {
	const x: number[] = [];
	const y: number[] = [];
	const before = getTeams(history, season - yearsAgo);
	for (const t of getTeams(history, season)) {
		const t2 = before.find(({ team }) => team === t.team);
		if (t2) {
			x.push(t.mov);
			y.push(t2.mov);
		}
	}
	return correlation(x, y);
};

type SeasonMetric = Omit<Metric, "get"> & {
	get: (players: SeasonPlayer[], history: History, season: number) => number;
};

const SEASON_METRICS: SeasonMetric[] = [
	{
		label: "Minutes by rookies",
		digits: 1,
		unit: "%",
		get: (players) => getMinutesPercent(players, isRookie),
	},
	{
		label: "Rookies who are regulars",
		digits: 1,
		get: (players) => players.filter((p) => isRookie(p) && isRegular(p)).length,
	},
	{
		label: "Average BPM of rookies",
		digits: 1,
		get: (players) => getAverageBpm(players.filter(isRookie)),
	},
	{
		label: "Best rookie, BPM",
		digits: 1,
		get: (players) =>
			Math.max(
				...players.filter((p) => isRookie(p) && isRegular(p)).map((p) => p.bpm),
			),
	},
	...(
		[
			["22 or younger", [0, 22]],
			["23-26", [23, 26]],
			["27-31", [27, 31]],
			["32+", [32, 99]],
		] as [string, Range][]
	).map(([label, ages]) => ({
		label: `Minutes by age ${label}`,
		digits: 1,
		unit: "%" as const,
		get: (players: SeasonPlayer[]) =>
			getMinutesPercent(players, (p) => isBetween(p.age, ages)),
	})),
	{
		label: "Top 10 players, average age",
		digits: 1,
		get: (players) => mean(getTopPlayers(players, 10).map((p) => p.age)),
	},
	{
		label: "Top 10 players, age 22 or younger",
		digits: 1,
		get: (players) =>
			getTopPlayers(players, 10).filter((p) => p.age <= 22).length,
	},
	{
		label: "Top 10 players, age 32+",
		digits: 1,
		get: (players) =>
			getTopPlayers(players, 10).filter((p) => p.age >= 32).length,
	},
	{
		label: "SD of BPM, regulars",
		digits: 1,
		get: (players) => sd(players.filter(isRegular).map((p) => p.bpm)),
	},
	{
		label: "Best BPM, regulars",
		digits: 1,
		get: (players) => Math.max(...players.filter(isRegular).map((p) => p.bpm)),
	},
	{
		label: "Regulars with BPM of 5+",
		digits: 1,
		get: (players) => players.filter((p) => isRegular(p) && p.bpm >= 5).length,
	},
	{
		label: "Games played per 82, players with 28+ minutes per game",
		digits: 1,
		get: (players) =>
			mean(
				players
					.filter((p) => p.gp >= 20 && p.min / p.gp >= 28)
					.map((p) => p.gp),
			),
	},
];

const TEAM_SEASON_METRICS: SeasonMetric[] = [
	{
		label: "SD of MOV",
		digits: 1,
		get: (_players, history, season) =>
			sd(getTeams(history, season).map((t) => t.mov)),
	},
	{
		label: "Best MOV",
		digits: 1,
		get: (_players, history, season) =>
			Math.max(...getTeams(history, season).map((t) => t.mov)),
	},
	...[1, 3, 5].map((yearsAgo) => ({
		label: `Correlation of MOV with ${yearsAgo === 1 ? "last season" : `${yearsAgo} seasons ago`}`,
		digits: 2,
		get: (_players: SeasonPlayer[], history: History, season: number) =>
			getMovCorrelation(history, season, yearsAgo),
	})),
	{
		label: "Minutes by players who were on the same team last season",
		digits: 0,
		unit: "%",
		get: (players) =>
			getMinutesPercent(players, (p) =>
				p.career.seasons.some(
					(row) => row.season === p.season - 1 && row.team === p.team,
				),
			),
	},
];

const getChampions = (history: History, seasons: Range) =>
	range(...seasons)
		.map((season) => getTeams(history, season).find((t) => t.champion))
		.filter((t) => t !== undefined);

// These need many seasons to calculate
const DYNASTY_SEASONS = 10;
const DYNASTY_METRICS: Metric[] = [
	{
		label: `Different champions in ${DYNASTY_SEASONS} seasons`,
		digits: 1,
		get: (history, seasons) =>
			new Set(getChampions(history, seasons).map((t) => t.team)).size,
	},
	{
		label: "Champions who had the best MOV",
		digits: 0,
		unit: "%",
		get: (history, seasons) =>
			percent(getChampions(history, seasons), (t) =>
				getTeams(history, t.season).every((t2) => t2.mov <= t.mov),
			),
	},
	{
		label: `Different MVPs in ${DYNASTY_SEASONS} seasons`,
		digits: 1,
		get: (history, seasons) =>
			new Set(
				history.mvps
					.filter((row) => isBetween(row.season, seasons))
					.map((row) => row.name),
			).size,
	},
	{
		label: "Average age of MVPs",
		digits: 1,
		get: (history, seasons) =>
			mean(
				history.mvps
					.filter((row) => isBetween(row.season, seasons))
					.map((row) => row.age),
			),
	},
];

const getStandardError = (values: number[]) =>
	(sd(values) * Math.sqrt(values.length / (values.length - 1))) /
	Math.sqrt(values.length);

const toRow = (
	{ digits, label, unit }: Omit<Metric, "get">,
	values: number[],
	nbaValues: number[],
) => ({
	label,
	digits,
	unit,
	values: [mean(values), getStandardError(values), mean(nbaValues)],
	range: [Math.min(...nbaValues), Math.max(...nbaValues)] as Range,
});

const getColumns = (nbaTitle: string): Section["columns"] => [
	{ title: "Now", compare: true, role: "now" },
	{ title: "±", role: "se", sign: false },
	{ title: nbaTitle, role: "target" },
];

const formatRange = ([start, end]: Range) => `${start}-${String(end).slice(2)}`;

// Average VORP at each age for a group of players. If a player isn't in the league at some age, that counts as 0.
const getVorpByAge = (careers: Career[], numPlayers: number) => {
	const totals = CHART_AGES.map(() => 0);
	for (const { seasons } of careers) {
		for (const row of seasons) {
			const i = CHART_AGES.indexOf(row.age);
			if (i >= 0) {
				totals[i]! += row.vorp;
			}
		}
	}
	return totals.map((total) => total / numPlayers);
};

export const getCareerSections = (
	nba: History,
	histories: History[],
): Section[] => {
	const nbaDraftsLabel = `NBA ${formatRange(NBA_DRAFTS)} drafts`;
	const nbaSeasons: Range = [
		nba.lastSeason - NUM_NBA_SEASONS + 1,
		nba.lastSeason,
	];

	const getDraftRow = (metric: Metric) =>
		toRow(
			metric,
			histories.flatMap((history) =>
				splitRange(getDrafts(history), DRAFTS_PER_GROUP).map((drafts) =>
					metric.get(history, drafts),
				),
			),
			splitRange(NBA_DRAFTS, DRAFTS_PER_GROUP).map((drafts) =>
				metric.get(nba, drafts),
			),
		);

	const getSeasons = (history: History): Range => [
		history.firstSeason + NUM_SEASONS_SKIP,
		history.lastSeason,
	];

	const getSeasonRow = (metric: SeasonMetric) => {
		const get = (history: History, season: number) =>
			metric.get(getSeasonPlayers(history, season), history, season);

		// Seasons in the same league are not independent, so the standard error has to be from leagues rather than seasons
		return toRow(
			metric,
			histories.map((history) =>
				mean(
					range(...getSeasons(history)).map((season) => get(history, season)),
				),
			),
			range(...nbaSeasons).map((season) => get(nba, season)),
		);
	};

	const getDynastyRow = (metric: Metric) =>
		toRow(
			metric,
			histories.flatMap((history) =>
				splitRange(getSeasons(history), DYNASTY_SEASONS).map((seasons) =>
					metric.get(history, seasons),
				),
			),
			splitRange(
				[nba.lastSeason - 4 * DYNASTY_SEASONS + 1, nba.lastSeason],
				DYNASTY_SEASONS,
			).map((seasons) => metric.get(nba, seasons)),
		);

	// For charts, combine all drafts
	const groups = [
		{
			role: "target" as const,
			careers: getClasses(nba, NBA_DRAFTS),
			numDrafts: getNumDrafts(NBA_DRAFTS),
		},
		{
			role: "now" as const,
			careers: histories.flatMap((history) =>
				getClasses(history, getDrafts(history)),
			),
			numDrafts: sum(
				histories.map((history) => getNumDrafts(getDrafts(history))),
			),
		},
	];
	type Group = (typeof groups)[number];
	const getChart = (
		title: string,
		getValues: (group: Group) => (number | undefined)[],
		options: Partial<SeriesChart> = {},
	): SeriesChart => ({
		type: "line",
		title,
		x: CHART_AGES,
		xTitle: "Age",
		digits: 1,
		lines: groups.map((group) => ({
			role: group.role,
			values: getValues(group),
		})),
		...options,
	});

	const getRankedChart = (title: string, start: number, end: number) =>
		getChart(title, ({ careers, numDrafts }) =>
			getVorpByAge(
				getRanked(careers, numDrafts, start, end),
				(end - start + 1) * numDrafts,
			),
		);

	const getPickChart = (title: string, picks: Range) =>
		getChart(title, ({ careers, numDrafts }) =>
			getVorpByAge(
				careers.filter(({ pick }) => isBetween(pick ?? 99, picks)),
				getNumDrafts(picks) * numDrafts,
			),
		);

	const getPickValueChart = (
		title: string,
		getValue: (career: Career) => number,
		options: Partial<SeriesChart> = {},
	) =>
		getChart(
			title,
			({ careers, numDrafts }) =>
				getAverageByPick(
					careers.map((career) => ({
						pick: career.pick,
						value: getValue(career),
					})),
					numDrafts,
				),
			{ x: range(1, NUM_PICKS), xTitle: "Pick", ...options },
		);

	// No need to wait until careers are over for this, so it can be from recent drafts
	const rookieDrafts: Range = [
		nba.lastSeason - NUM_NBA_SEASONS,
		nba.lastSeason - 1,
	];
	const getRookieValues = (history: History, drafts: Range) =>
		getClasses(history, drafts).map(({ pick, seasons }) => ({
			pick,
			value: seasons[0]?.vorp ?? 0,
		}));
	const rookieChart: SeriesChart = {
		type: "line",
		title: `Rookie season VORP, NBA ${formatRange(rookieDrafts)} drafts`,
		x: range(1, NUM_PICKS),
		xTitle: "Pick",
		digits: 2,
		lines: [
			{
				role: "target",
				values: getAverageByPick(
					getRookieValues(nba, rookieDrafts),
					getNumDrafts(rookieDrafts),
				),
			},
			{
				role: "now",
				values: getAverageByPick(
					histories.flatMap((history) =>
						getRookieValues(history, [
							history.firstSeason,
							history.lastSeason - 1,
						]),
					),
					sum(histories.map((row) => row.lastSeason - row.firstSeason)),
				),
			},
		],
	};

	const getStillPlaying = ({ careers }: Group, bpm: Range) => {
		const lastAges = getLastAges(careers, bpm);
		return CHART_AGES.map((age) =>
			age < 28 ? undefined : percent(lastAges, (lastAge) => lastAge >= age),
		);
	};

	const getAverageChange = ({ careers }: Group) =>
		CHART_AGES.map((age) => {
			let total = 0;
			let totalWeight = 0;
			let n = 0;
			for (const { seasons } of careers) {
				const row = seasons.find((row) => row.age === age - 1);
				const row2 = seasons.find((row) => row.age === age);
				if (row && row2 && Math.min(row.min, row2.min) >= MIN_MINUTES_BPM) {
					const weight = 1 / (1 / row.min + 1 / row2.min);
					total += weight * (row2.bpm - row.bpm);
					totalWeight += weight;
					n += 1;
				}
			}
			return n >= 20 ? total / totalWeight : undefined;
		});

	const minutesByAge = (history: History, seasons: Range) => {
		const players = range(...seasons).flatMap((season) =>
			getSeasonPlayers(history, season),
		);
		return CHART_AGES.map((age) =>
			getMinutesPercent(players, (p) => p.age === age),
		);
	};

	// A few stars, from the best to the worst
	const NUM_INDIVIDUALS = 8;
	const getIndividuals = ({
		careers,
		numDrafts,
		role,
	}: Group): SeriesChart["lines"] =>
		range(1, NUM_INDIVIDUALS).map((i) => {
			const stars = getRanked(careers, numDrafts, 1, STARS_PER_CLASS);
			const { name, seasons } =
				stars[Math.floor(((i - 0.5) / NUM_INDIVIDUALS) * stars.length)]!;
			return {
				role,
				label: name,
				values: CHART_AGES.map((age) => {
					const row = seasons.find((row) => row.age === age);
					return row && row.min >= MIN_MINUTES_BPM ? row.bpm : undefined;
				}),
			};
		});

	return [
		{
			title: "Value by age",
			subtitle: "average VORP per season",
			columns: [],
			rows: [],
			charts: [
				getChart("All players, total per draft", ({ careers, numDrafts }) =>
					getVorpByAge(careers, numDrafts),
				),
				getRankedChart("Stars (best 2 per draft)", 1, STARS_PER_CLASS),
				getRankedChart("Good players (3rd to 10th best)", 3, 10),
				getRankedChart("Average players (11th to 30th best)", 11, 30),
			],
			notes: [
				"Ranked by career VORP. Seasons when a player is not in the league count as 0.",
			],
		},
		{
			title: "Value by age and draft position",
			subtitle: "average VORP per season",
			columns: [],
			rows: [],
			charts: [
				getPickChart("#1 pick", [1, 1]),
				getPickChart("#2 to #5", [2, 5]),
				getPickChart("#6 to #14", [6, 14]),
				getPickChart("#15 to #30", [15, 30]),
				getPickChart("#31 to #60", [31, 60]),
				getChart("Undrafted, total per draft", ({ careers, numDrafts }) =>
					getVorpByAge(
						careers.filter(({ pick }) => pick === undefined),
						numDrafts,
					),
				),
			],
			notes: [
				"Players who never make it count as 0. In the NBA, #1 is only 20 players.",
			],
		},
		{
			title: "Value by draft position",
			columns: [],
			rows: [],
			charts: [
				rookieChart,
				getPickValueChart("Career VORP", getCareerVorp),
				getPickValueChart(
					"Regulars for 5+ seasons (%)",
					(career) => (getNumRegularSeasons(career) >= 5 ? 100 : 0),
					{ digits: 0 },
				),
			],
			notes: [
				"Averages, including players who never make it. After #3, nearby picks are included too.",
			],
		},
		{
			title: "Draft",
			chart: "range",
			rangeTitle: `Lowest to highest group of ${DRAFTS_PER_GROUP} NBA drafts`,
			columns: getColumns(nbaDraftsLabel),
			rows: DRAFT_METRICS.map(getDraftRow),
			notes: [
				`Stars are the best ${STARS_PER_CLASS} players per draft, by career VORP.`,
			],
		},
		{
			title: "Aging",
			columns: [],
			rows: [],
			charts: [
				getChart(
					"Average change in BPM from the previous season",
					getAverageChange,
					{ digits: 2, sign: true },
				),
				{
					type: "line",
					title: `Share of minutes (%), NBA ${formatRange(nbaSeasons)}`,
					x: CHART_AGES,
					xTitle: "Age",
					digits: 1,
					lines: [
						{ role: "target", values: minutesByAge(nba, nbaSeasons) },
						{
							role: "now",
							values: histories
								.map((history) => minutesByAge(history, getSeasons(history)))
								.reduce((total, values) =>
									total.map((value, i) => value + values[i]!),
								)
								.map((value) => value / histories.length),
						},
					],
				},
				getChart(
					"Still a regular (%), average players at 26-28",
					(group) => getStillPlaying(group, [-1, 1]),
					{ digits: 0 },
				),
				getChart(
					"Still a regular (%), good players at 26-28",
					(group) => getStillPlaying(group, [1, 100]),
					{ digits: 0 },
				),
			],
			notes: [
				"Average is a BPM of -1 to 1, and good is over 1. Regulars play 1000+ minutes. The first chart only has players with 500+ minutes in both seasons.",
			],
		},
		{
			title: "Careers",
			chart: "range",
			rangeTitle: `Lowest to highest group of ${DRAFTS_PER_GROUP} NBA drafts`,
			columns: getColumns(nbaDraftsLabel),
			rows: CAREER_METRICS.map(getDraftRow),
			notes: [
				`Stars are the best ${STARS_PER_CLASS} players per draft, by career VORP. Good is a BPM of 0+. Regulars play 1000+ minutes.`,
			],
		},
		{
			title: "Individual stars",
			subtitle: "BPM",
			columns: [],
			rows: [],
			charts: [
				{
					type: "line",
					title: "Real players",
					x: CHART_AGES,
					xTitle: "Age",
					digits: 1,
					lines: getIndividuals(groups[0]!),
				},
				{
					type: "line",
					title: "Random players",
					x: CHART_AGES,
					xTitle: "Age",
					digits: 1,
					lines: getIndividuals(groups[1]!),
				},
			],
			notes: [
				`${NUM_INDIVIDUALS} players in each chart, evenly spaced from the best star to the worst.`,
			],
		},
		{
			title: "Age and experience",
			subtitle: "each season",
			chart: "range",
			columns: getColumns(`NBA ${formatRange(nbaSeasons)}`),
			rows: SEASON_METRICS.map(getSeasonRow),
			notes: ["Top 10 is by VORP."],
		},
		{
			title: "Teams over time",
			chart: "range",
			columns: getColumns(`NBA ${formatRange(nbaSeasons)}`),
			rows: [
				...TEAM_SEASON_METRICS.map(getSeasonRow),
				...DYNASTY_METRICS.map(getDynastyRow),
			],
			notes: [
				`For champions and MVPs, the NBA range is for groups of ${DYNASTY_SEASONS} seasons.`,
			],
		},
		getOvrSection(histories),
		getStabilitySection(histories),
	];
};

const getOvr = (career: Career, season: number) =>
	career.ratings?.find((row) => row.season === season)?.ovr;

const getOvrSection = (histories: History[]): Section => {
	const careers = histories.flatMap((history) =>
		getClasses(history, getDrafts(history)),
	);

	// Compare pot at some age with what actually happened
	const getPotRow = (label: string, getIndex: (career: Career) => number) => {
		const peaks: { peak: number; pot: number }[] = [];
		for (const career of careers) {
			const ratings = career.ratings ?? [];
			const row = ratings[getIndex(career)];

			// Bad players retire too soon to know
			if (row && row.age < 29 && row.pot >= 50) {
				peaks.push({
					pot: row.pot,
					peak: Math.max(
						...ratings
							.filter(({ age }) => isBetween(age, [row.age, 29]))
							.map(({ ovr }) => ovr),
					),
				});
			}
		}
		return {
			label,
			digits: 0,
			unit: "%" as const,
			values: [
				// Ratings are rounded, so ties count as half
				100 *
					mean(
						peaks.map(({ peak, pot }) =>
							peak > pot ? 1 : peak === pot ? 0.5 : 0,
						),
					),
				25,
			],
		};
	};
	const atAge = (age: number) => (career: Career) =>
		(career.ratings ?? []).findIndex((row) => row.age === age);

	const getPerSeason = (minOvr: number) =>
		mean(
			histories.flatMap((history) =>
				range(history.firstSeason + NUM_SEASONS_SKIP, history.lastSeason).map(
					(season) =>
						history.careers.filter((career) =>
							career.ratings?.some(
								(row) => row.season === season && row.ovr >= minOvr,
							),
						).length,
				),
			),
		);

	const regulars = histories.flatMap((history) =>
		history.careers.flatMap((career) =>
			career.seasons.filter(isRegular).flatMap((row) => {
				const ovr = getOvr(career, row.season);
				return ovr === undefined ? [] : [{ bpm: row.bpm, ovr }];
			}),
		),
	);

	return {
		title: "ovr and pot",
		columns: [
			{ title: "Now", compare: true, role: "now" },
			{ title: "Expected", role: "target" },
		],
		rows: [
			{
				label: "Correlation of ovr and BPM, regulars",
				digits: 2,
				values: [
					correlation(
						regulars.map((row) => row.ovr),
						regulars.map((row) => row.bpm),
					),
				],
			},
			...[60, 70, 80].map((ovr) => ({
				label: `Players with ${ovr}+ ovr, per season`,
				digits: 1,
				values: [getPerSeason(ovr)],
			})),
			getPotRow("Peak ovr ends up above pot, draft prospects", () => 0),
			getPotRow("Peak ovr ends up above pot, age 22", atAge(22)),
			getPotRow("Peak ovr ends up above pot, age 25", atAge(25)),
		],
		notes: [
			"pot is the 75th percentile of peak ovr up to age 29, so a quarter of players should do better. This is only for players with 50+ pot, because worse players often retire before 29.",
		],
	};
};

const getStabilitySection = (histories: History[]): Section => {
	const getValues = (
		get: (players: SeasonPlayer[], history: History, season: number) => number,
	) =>
		[0, 1, 2].map((third) =>
			mean(
				histories.flatMap((history) => {
					const numSeasons = history.lastSeason - history.firstSeason + 1;
					const length = Math.floor(numSeasons / 3);
					const start = history.firstSeason + third * length;
					return range(start, start + length - 1).map((season) =>
						get(getSeasonPlayers(history, season), history, season),
					);
				}),
			),
		);

	const rows: [
		string,
		number,
		(players: SeasonPlayer[], history: History, season: number) => number,
	][] = [
		[
			"PTS per game",
			1,
			(_players, history, season) =>
				mean(getTeams(history, season).map((t) => t.pts)),
		],
		[
			"SD of MOV",
			1,
			(_players, history, season) =>
				sd(getTeams(history, season).map((t) => t.mov)),
		],
		[
			"SD of BPM, regulars",
			1,
			(players) => sd(players.filter(isRegular).map((p) => p.bpm)),
		],
		[
			"Average ovr, regulars",
			1,
			(players, _history, season) =>
				mean(
					players
						.filter(isRegular)
						.map((p) => getOvr(p.career, season))
						.filter((ovr) => ovr !== undefined),
				),
		],
		[
			"Average age, by minutes",
			1,
			(players) =>
				sum(players.map((p) => p.min * p.age)) / sum(players.map((p) => p.min)),
		],
	];

	return {
		title: "Stability",
		subtitle: "do leagues change over time?",
		columns: [
			{ title: "First third of seasons", compare: true },
			{ title: "Middle third", compare: true },
			{ title: "Last third", compare: true },
		],
		rows: rows.map(([label, digits, get]) => ({
			label,
			digits,
			values: getValues(get),
		})),
	};
};
