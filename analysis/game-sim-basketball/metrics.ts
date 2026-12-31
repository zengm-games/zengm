import {
	emptyStats,
	PLAYER_STATS,
	type LeagueSeason,
	type NbaResult,
	type Player,
	type PlayerSeason,
	type PlayoffsResult,
	type Stats,
	type TeamSeason,
} from "./types.ts";

// Regulars, for metrics about differences between players
const MIN_MINUTES = 1000;

// Standard deviation of the margin in a game between equal teams
const GAME_MARGIN_SD = 13;

export const sum = (values: number[]) => {
	return values.reduce((total, value) => total + value, 0);
};

export const mean = (values: number[]) => sum(values) / values.length;

export const sd = (values: number[]) => {
	const average = mean(values);
	return Math.sqrt(mean(values.map((value) => (value - average) ** 2)));
};

export const correlation = (x: number[], y: number[]) => {
	const meanX = mean(x);
	const meanY = mean(y);
	return (
		mean(x.map((value, i) => (value - meanX) * (y[i]! - meanY))) /
		(sd(x) * sd(y))
	);
};

export const percent = <T>(rows: T[], filter: (row: T) => boolean) => {
	return (100 * rows.filter(filter).length) / rows.length;
};

export const quantile = (values: number[], q: number) => {
	const sorted = values.toSorted((a, b) => a - b);
	return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
};

const totalStats = (rows: Stats[], weights?: number[]) => {
	return Object.fromEntries(
		PLAYER_STATS.map((key) => [
			key,
			sum(rows.map((row, i) => row[key] * (weights?.[i] ?? 1))),
		]),
	) as Stats;
};

const tsp = (stats: Stats) => {
	return (100 * stats.pts) / (2 * (stats.fga + 0.44 * stats.fta));
};

const possessions = (stats: Stats, opp: Stats) => {
	const estimate = (a: Stats, b: Stats) =>
		a.fga -
		1.07 * (a.orb / (a.orb + b.drb)) * (a.fga - a.fg) +
		a.tov +
		0.4 * a.fta;
	const possessions = (estimate(stats, opp) + estimate(opp, stats)) / 2;

	// The NBA didn't record offensive rebounds before 1974. 3 is the average difference from 1974 to 1983.
	return Number.isNaN(possessions)
		? stats.fga + 0.4 * stats.fta + 3 * stats.gp
		: possessions;
};

export const getMov = (t: TeamSeason) => {
	return (t.stats.pts - t.opp.pts) / t.stats.gp;
};

export const getRegulars = (league: LeagueSeason, minMinutes = MIN_MINUTES) => {
	return league.players.filter((p) => p.stats.min >= minMinutes);
};

const getUsage = ({ stats }: PlayerSeason) =>
	(stats.fga + 0.44 * stats.fta + stats.tov) / stats.min;

const getPtsPerGame = ({ stats }: PlayerSeason) => stats.pts / stats.gp;

const getTopScorers = (league: LeagueSeason) =>
	getRegulars(league)
		.toSorted((a, b) => getPtsPerGame(b) - getPtsPerGame(a))
		.slice(0, 10);

const per36 = (p: PlayerSeason, key: keyof Stats) => {
	return (36 * p.stats[key]) / p.stats.min;
};

export type Metric = {
	label: string;
	digits: number;
	unit?: "%";

	// Calculated for each season of each league, and then averaged
	get: (league: LeagueSeason) => number;
};

const perGame = (label: string, key: keyof Stats): Metric => ({
	label,
	digits: 1,
	get: ({ teams }) => {
		const total = totalStats(teams.map((t) => t.stats));
		return total[key] / total.gp;
	},
});

export const LEAGUE_METRICS: Metric[] = [
	perGame("PTS", "pts"),
	{
		label: "Pace",
		digits: 1,
		get: ({ teams }) => {
			const stats = totalStats(teams.map((t) => t.stats));
			const opp = totalStats(teams.map((t) => t.opp));
			return (48 * 5 * possessions(stats, opp)) / stats.min;
		},
	},
	{
		label: "TS%",
		digits: 1,
		get: ({ teams }) => tsp(totalStats(teams.map((t) => t.stats))),
	},
	{
		label: "2P%",
		digits: 1,
		get: ({ teams }) => {
			const total = totalStats(teams.map((t) => t.stats));
			return (100 * (total.fg - total.tp)) / (total.fga - total.tpa);
		},
	},
	{
		label: "3P%",
		digits: 1,
		get: ({ teams }) => {
			const total = totalStats(teams.map((t) => t.stats));
			return (100 * total.tp) / total.tpa;
		},
	},
	{
		label: "FT%",
		digits: 1,
		get: ({ teams }) => {
			const total = totalStats(teams.map((t) => t.stats));
			return (100 * total.ft) / total.fta;
		},
	},
	perGame("FGA", "fga"),
	perGame("3PA", "tpa"),
	perGame("FTA", "fta"),
	perGame("ORB", "orb"),
	perGame("DRB", "drb"),
	perGame("AST", "ast"),
	perGame("TOV", "tov"),
	perGame("STL", "stl"),
	perGame("BLK", "blk"),
	perGame("PF", "pf"),
	{
		label: "PTS per 100 possessions",
		digits: 1,
		get: ({ teams }) => {
			const stats = totalStats(teams.map((t) => t.stats));
			return (
				(100 * stats.pts) /
				possessions(stats, totalStats(teams.map((t) => t.opp)))
			);
		},
	},
];

const percentOfMinutes = (
	{ players }: LeagueSeason,
	filter: (p: PlayerSeason) => boolean,
) => {
	return (
		(100 * sum(players.filter(filter).map((p) => p.stats.min))) /
		sum(players.map((p) => p.stats.min))
	);
};

export const PLAYER_METRICS: Metric[] = [
	{
		label: "Over 60% of shots from 3",
		digits: 1,
		unit: "%",
		get: (league) =>
			percent(getRegulars(league), (p) => p.stats.tpa / p.stats.fga > 0.6),
	},
	{
		label: "Under 5% of shots from 3",
		digits: 1,
		unit: "%",
		get: (league) =>
			percent(getRegulars(league), (p) => p.stats.tpa / p.stats.fga < 0.05),
	},
	{
		label: "Under 60% FT%",
		digits: 1,
		unit: "%",
		get: (league) =>
			percent(
				getRegulars(league),
				(p) => p.stats.fta > 0 && p.stats.ft / p.stats.fta < 0.6,
			),
	},
	{
		label: "Correlation of usage and TS%",
		digits: 2,
		get: (league) => {
			const players = getRegulars(league);
			return correlation(
				players.map(getUsage),
				players.map((p) => tsp(p.stats)),
			);
		},
	},
	{
		label: "Correlation of usage and AST",
		digits: 2,
		get: (league) => {
			const players = getRegulars(league);
			return correlation(
				players.map(getUsage),
				players.map((p) => p.stats.ast / p.stats.min),
			);
		},
	},
	{
		label: "10 best scorers, PTS per game",
		digits: 1,
		get: (league) => mean(getTopScorers(league).map(getPtsPerGame)),
	},
	{
		label: "10 best scorers, TS% above average",
		digits: 1,
		get: (league) => {
			const all = emptyStats();
			for (const { stats } of league.players) {
				for (const key of ["pts", "fga", "fta"] as const) {
					all[key] += stats[key];
				}
			}
			return mean(getTopScorers(league).map((p) => tsp(p.stats))) - tsp(all);
		},
	},
	{
		label: "Minutes by rookies",
		digits: 1,
		unit: "%",
		get: (league) => percentOfMinutes(league, (p) => p.rookie),
	},
	{
		label: "Minutes by age 32+",
		digits: 1,
		unit: "%",
		get: (league) => percentOfMinutes(league, (p) => p.age >= 32),
	},
	{
		label: "SD of height (inches)",
		digits: 2,
		get: (league) => sd(getRegulars(league).map((p) => 0.27 * p.hgt)),
	},
];

const getMiss = ({ teams }: LeagueSeason) => {
	const ovrs = teams.map((t) => t.ovr!);
	const movs = teams.map(getMov);
	const r = correlation(ovrs, movs);
	const luck = mean(teams.map((t) => GAME_MARGIN_SD ** 2 / t.stats.gp));
	return Math.sqrt(Math.max(0, (1 - r ** 2) * sd(movs) ** 2 - luck));
};

export const TEAM_METRICS: Metric[] = [
	{
		label: "SD of MOV",
		digits: 1,
		get: ({ teams }) => sd(teams.map(getMov)),
	},
	{
		label: "SD of points scored per 100",
		digits: 1,
		get: ({ teams }) => sd(teams.map((t) => getTeamRatings(t).off)),
	},
	{
		label: "SD of points allowed per 100",
		digits: 1,
		get: ({ teams }) => sd(teams.map((t) => getTeamRatings(t).def)),
	},
	{
		label: "Correlation of team ovr and MOV",
		digits: 2,
		get: ({ teams }) =>
			correlation(
				teams.map((t) => t.ovr!),
				teams.map(getMov),
			),
	},
	{
		label: "Typical miss of team ovr, without luck",
		digits: 1,
		get: getMiss,
	},
];

// Offensive and defensive rating
export const getTeamRatings = (t: TeamSeason) => {
	const poss = possessions(t.stats, t.opp);
	return {
		off: (100 * t.stats.pts) / poss,
		def: (100 * t.opp.pts) / poss,
	};
};

// How much players differ from each other in each stat, and how much of that is from height
export type PlayerStat = {
	label: string;
	digits: number;
	get: (p: PlayerSeason) => number | undefined;
};
export const PLAYER_STAT_METRICS: PlayerStat[] = [
	...(
		[
			["PTS", "pts"],
			["FGA", "fga"],
			["FTA", "fta"],
			["ORB", "orb"],
			["DRB", "drb"],
			["AST", "ast"],
			["TOV", "tov"],
			["STL", "stl"],
			["BLK", "blk"],
			["PF", "pf"],
		] as const
	).map(([label, key]): PlayerStat => ({
		label,
		digits: 2,
		get: (p) => per36(p, key),
	})),
	{
		label: "3PA% (of FGA)",
		digits: 1,
		get: ({ stats }) => (100 * stats.tpa) / stats.fga,
	},
	{
		label: "2P%",
		digits: 1,
		get: ({ stats }) => (100 * (stats.fg - stats.tp)) / (stats.fga - stats.tpa),
	},
	{
		label: "3P% (150+ attempts)",
		digits: 1,
		get: ({ stats }) =>
			stats.tpa >= 150 ? (100 * stats.tp) / stats.tpa : undefined,
	},
	{
		label: "FT% (80+ attempts)",
		digits: 1,
		get: ({ stats }) =>
			stats.fta >= 80 ? (100 * stats.ft) / stats.fta : undefined,
	},
	{ label: "TS%", digits: 1, get: ({ stats }) => tsp(stats) },
	{ label: "USG%", digits: 1, get: ({ stats }) => stats.usgp },
	{ label: "PER", digits: 1, get: ({ stats }) => stats.per },
	{
		label: "WS/48",
		digits: 3,
		get: ({ stats }) => (48 * stats.ws) / stats.min,
	},
	{ label: "BPM", digits: 1, get: ({ stats }) => stats.bpm },
	{
		label: "Minutes per game",
		digits: 1,
		get: ({ stats }) => stats.min / stats.gp,
	},
];

const leaderPerGame = (label: string, key: keyof Stats): PlayerStat => ({
	label: `${label} per game`,
	digits: 1,
	get: ({ stats }) => stats[key] / stats.gp,
});

// Stats where it's interesting who is the best in the league
export const LEADER_STATS: PlayerStat[] = [
	leaderPerGame("PTS", "pts"),
	{
		label: "TRB per game",
		digits: 1,
		get: ({ stats }) => (stats.orb + stats.drb) / stats.gp,
	},
	leaderPerGame("ORB", "orb"),
	leaderPerGame("AST", "ast"),
	leaderPerGame("STL", "stl"),
	leaderPerGame("BLK", "blk"),
	leaderPerGame("3P", "tp"),
	leaderPerGame("FTA", "fta"),
	leaderPerGame("TOV", "tov"),
	...PLAYER_STAT_METRICS.filter(({ label }) =>
		[
			"3P% (150+ attempts)",
			"FT% (80+ attempts)",
			"TS%",
			"USG%",
			"PER",
			"WS/48",
			"BPM",
			"Minutes per game",
		].includes(label),
	),
	{ label: "WS", digits: 1, get: ({ stats }) => stats.ws },
	{ label: "VORP", digits: 1, get: ({ stats }) => stats.vorp },
];

const getKnownValues = (players: PlayerSeason[], stat: PlayerStat) =>
	players.flatMap((p) => {
		const value = stat.get(p);
		return value !== undefined && Number.isFinite(value) ? [{ p, value }] : [];
	});

export const getLeader = (league: LeagueSeason, stat: PlayerStat) =>
	Math.max(
		...getKnownValues(getRegulars(league), stat).map(({ value }) => value),
	);

export const getSpread = (league: LeagueSeason, stat: PlayerStat) => {
	const rows = getKnownValues(getRegulars(league), stat);
	const values = rows.map(({ value }) => value);
	return {
		sd: sd(values),
		hgt: correlation(
			values,
			rows.map(({ p }) => p.hgt),
		),
	};
};

// How much teams differ from each other in some league average, either for their own stats or for what they allow
export const getTeamSpread = (
	league: LeagueSeason,
	metric: Metric,
	whose: "own" | "opp",
) =>
	sd(
		league.teams.map((t) =>
			metric.get({
				...league,
				teams: [whose === "own" ? t : { ...t, stats: t.opp, opp: t.stats }],
			}),
		),
	);

export const NUM_PICKS = 60;

// Average value of each draft pick. A single pick is too random, especially in the NBA, so include nearby picks.
export const getAverageByPick = (
	players: { pick?: number; value: number }[],
	numDrafts: number,
) => {
	const totals = Array.from({ length: NUM_PICKS }, () => 0);
	for (const { pick, value } of players) {
		if (pick !== undefined && pick <= NUM_PICKS) {
			totals[pick - 1]! += value / numDrafts;
		}
	}
	return totals.map((_, i) => {
		const pick = i + 1;
		const distance = Math.min(Math.floor(pick / 4), NUM_PICKS - pick, 6);
		return mean(totals.slice(i - distance, i + distance + 1));
	});
};

// Ages 24 to 30, so differences between aging curves mostly don't matter
export const getRatingsDistribution = (players: Player[], rating: string) => {
	const values = players
		.filter((p) => p.tid >= 0 && p.age >= 24 && p.age <= 30)
		.map((p) => p.ratings[rating]!);
	return {
		mean: mean(values),
		sd: sd(values),
		over80: percent(values, (value) => value >= 80),
		over90: percent(values, (value) => value >= 90),
	};
};

// Playoffs compared with the regular season
type Matchup = { stats: Stats; opp: Stats; weight: number };
const getRates = (rows: Matchup[]) => {
	const weights = rows.map((row) => row.weight);
	const stats = totalStats(
		rows.map((row) => row.stats),
		weights,
	);
	const opp = totalStats(
		rows.map((row) => row.opp),
		weights,
	);
	const poss = possessions(stats, opp);

	return {
		pace: (48 * 5 * poss) / stats.min,
		pts: (100 * stats.pts) / poss,
		twoPointer: (100 * (stats.fg - stats.tp)) / (stats.fga - stats.tpa),
		threePointer: (100 * stats.tp) / stats.tpa,
		fta: (100 * stats.fta) / poss,
		ast: (100 * stats.ast) / poss,
		tov: (100 * stats.tov) / poss,

		// These are by the defense
		pf: (100 * opp.pf) / poss,
		stl: (100 * opp.stl) / poss,
		blk: (100 * opp.blk) / poss,
	};
};
type Rates = ReturnType<typeof getRates>;

export const PLAYOFF_CHANGES: {
	key: keyof Rates;
	label: string;
	relative: boolean;
}[] = [
	{ key: "pace", label: "Pace", relative: true },
	{ key: "pts", label: "Points per 100 possessions", relative: false },
	{ key: "twoPointer", label: "2P%", relative: false },
	{ key: "threePointer", label: "3P%", relative: false },
	{ key: "fta", label: "FTA", relative: true },
	{ key: "pf", label: "PF", relative: true },
	{ key: "ast", label: "AST", relative: true },
	{ key: "tov", label: "TOV", relative: true },
	{ key: "stl", label: "STL", relative: true },
	{ key: "blk", label: "BLK", relative: true },
];

const getChanges = (before: Rates, after: Rates) => {
	return PLAYOFF_CHANGES.map(({ key, relative }) =>
		relative ? 100 * (after[key] / before[key] - 1) : after[key] - before[key],
	);
};

const toMatchups = (teams: TeamSeason[]) => {
	return teams.map(({ stats, opp }): Matchup => ({ stats, opp, weight: 1 }));
};

export const getPlayoffChanges = ({ playoffs, regular }: PlayoffsResult) => {
	return getChanges(
		getRates(toMatchups(regular)),
		getRates(toMatchups(playoffs)),
	);
};

// In the NBA, only the best teams make the playoffs. So compare with what you'd expect when these teams play each other, based on the regular season.
export const getNbaPlayoffChanges = (
	league: LeagueSeason,
	playoffTeams: TeamSeason[],
) => {
	const offense: Matchup[] = [];
	const defense: Matchup[] = [];
	for (const playoffTeam of playoffTeams) {
		const t = league.teams.find((row) => row.id === playoffTeam.id)!;
		const weight = playoffTeam.stats.gp / t.stats.gp;
		offense.push({ stats: t.stats, opp: t.opp, weight });
		defense.push({ stats: t.opp, opp: t.stats, weight });
	}

	const average = getRates(toMatchups(league.teams));
	const expected = getRates(offense);
	const allowed = getRates(defense);
	for (const { key } of PLAYOFF_CHANGES) {
		expected[key] += allowed[key] - average[key];
	}
	return getChanges(expected, getRates(toMatchups(playoffTeams)));
};

// 1 means that better teams win by as much in the playoffs as they would in the regular season
export const getPlayoffMarginSlope = (results: PlayoffsResult[]) => {
	let numerator = 0;
	let denominator = 0;
	for (const { teams } of results) {
		const center = (get: (t: (typeof teams)[number]) => number) => {
			const average = mean(teams.map(get));
			return teams.map((t) => get(t) - average);
		};
		const half1 = center((t) => t.regular[0]);
		const half2 = center((t) => t.regular[1]);
		const playoffs = center((t) => t.playoffs);
		for (const [i, margin] of playoffs.entries()) {
			numerator += ((half1[i]! + half2[i]!) / 2) * margin;

			// Luck is different in each half, so it doesn't bias this
			denominator += half1[i]! * half2[i]!;
		}
	}
	return numerator / denominator;
};

export const getNbaPlayoffMarginSlope = (nba: NbaResult) => {
	let numerator = 0;
	let denominator = 0;
	for (const { season, teams } of nba.seasons) {
		const movs = new Map(teams.map((t) => [t.id, getMov(t)]));
		for (const t of nba.playoffTeams[season]!) {
			let expected = 0;
			let numGames = 0;
			for (const series of nba.series) {
				const i = series.ids.indexOf(t.id);
				if (series.season === season && i >= 0) {
					const games = series.won[0] + series.won[1];
					const opponent = series.ids[1 - i]!;
					expected += games * (movs.get(t.id)! - movs.get(opponent)!);
					numGames += games;
				}
			}
			if (numGames > 0) {
				expected /= numGames;
				numerator += numGames * expected * getMov(t);
				denominator += numGames * expected ** 2;
			}
		}
	}
	return numerator / denominator;
};

// How often the team with the better regular season MOV wins, in best of 7 series
export const getNbaSeriesPercent = (nba: NbaResult) => {
	const movs = new Map(
		nba.seasons.flatMap(({ season, teams }) =>
			teams.map((t): [string, number] => [`${season}|${t.id}`, getMov(t)]),
		),
	);
	return percent(
		nba.series.filter(({ won }) => Math.max(...won) === 4),
		({ ids, season, won }) => {
			const [mov0, mov1] = ids.map((id) => movs.get(`${season}|${id}`)!);
			return mov0! > mov1! === won[0] > won[1];
		},
	);
};

const standardize = (values: number[]) => {
	const average = mean(values);
	const scale = sd(values);
	return values.map((value) => (value - average) / scale);
};

// 1 is the best. Ties get the average rank.
export const getRanks = (values: number[]) => {
	return values.map((value) => {
		const better = values.filter((value2) => value2 > value).length;
		const ties = values.filter((value2) => value2 === value).length;
		return better + (ties + 1) / 2;
	});
};

// Combines the most common advanced stats
export const getQuality = (players: PlayerSeason[]) => {
	const bpm = standardize(players.map((p) => p.stats.bpm));
	const per = standardize(players.map((p) => p.stats.per));
	const ws48 = standardize(players.map((p) => p.stats.ws / p.stats.min));
	return players.map((_, i) => bpm[i]! + per[i]! + ws48[i]!);
};

// Compare types of players, using height and stats relative to the rest of the league
const TYPE_STATS = [
	"fga",
	"fta",
	"orb",
	"drb",
	"ast",
	"stl",
	"blk",
	"tov",
] as const;
type TypeRow = {
	p: PlayerSeason;

	// Relative to league average per minute
	relative: Record<(typeof TYPE_STATS)[number], number>;
	features: number[];
	star: boolean;
};

const getTypeRows = (leagues: LeagueSeason[], real: boolean) => {
	const rows: TypeRow[] = [];
	for (const league of leagues) {
		const total = totalStats(league.players.map((p) => p.stats));
		const players = getRegulars(league);
		const ranks = real ? getRanks(getQuality(players)) : undefined;

		const twoPointer = (total.fg - total.tp) / (total.fga - total.tpa);
		const threePointer = total.tp / total.tpa;
		const freeThrow = total.ft / total.fta;

		for (const [i, p] of players.entries()) {
			const { stats } = p;
			const relative = Object.fromEntries(
				TYPE_STATS.map((key) => [
					key,
					stats[key] / stats.min / (total[key] / total.min),
				]),
			) as TypeRow["relative"];

			// Shooting percentages have some average shots added, so players with few attempts aren't so extreme
			rows.push({
				p,
				relative,
				features: [
					...TYPE_STATS.map((key) => relative[key]),
					stats.tpa / stats.fga - total.tpa / total.fga,
					(stats.fg - stats.tp + 60 * twoPointer) /
						(stats.fga - stats.tpa + 60) -
						twoPointer,
					(stats.tp + 150 * threePointer) / (stats.tpa + 150) - threePointer,
					(stats.ft + 30 * freeThrow) / (stats.fta + 30) - freeThrow,
					p.hgt,
				],
				star: ranks !== undefined && ranks[i]! <= 20,
			});
		}
	}
	return rows;
};

const TYPES: { label: string; filter: (row: TypeRow) => boolean }[] = [
	{ label: `Everyone (${MIN_MINUTES}+ minutes)`, filter: () => true },
	{ label: "Top 20 players each season", filter: (row) => row.star },
	{
		label: "Over 60% of shots from 3",
		filter: ({ p }) => p.stats.tpa / p.stats.fga > 0.6,
	},
	{
		label: `6'6" and under, few 3s, lots of FTs`,
		filter: ({ features, p, relative }) =>
			p.hgt <= 45 && relative.fta > 1.6 && features[TYPE_STATS.length]! < 0,
	},
	{
		label: `6'10" and up, high-scoring`,
		filter: ({ p, relative }) => p.hgt >= 59 && relative.fga > 1.4,
	},
	{
		label: `6'10" and up, good passer`,
		filter: ({ p, relative }) => p.hgt >= 59 && relative.ast > 1.5,
	},
	{ label: "3.5x average BLK", filter: ({ relative }) => relative.blk > 3.5 },
	{ label: "1.9x average STL", filter: ({ relative }) => relative.stl > 1.9 },
	{ label: "2.3x average AST", filter: ({ relative }) => relative.ast > 2.3 },
	{
		label: "Under 60% FT%",
		filter: ({ p }) => p.stats.ft / p.stats.fta < 0.6,
	},
	{ label: "1.7x average FGA", filter: ({ relative }) => relative.fga > 1.7 },
];

export const getTypeMetrics = (nba: LeagueSeason[], random: LeagueSeason[]) => {
	const realRows = getTypeRows(nba, true);
	const randomRows = getTypeRows(random, false);

	// Same number of real and random players to look for matches in
	const step = realRows.length / Math.min(realRows.length, randomRows.length);
	const realPool: TypeRow[] = [];
	for (let i = 0; i < realRows.length; i += step) {
		realPool.push(realRows[Math.floor(i)]!);
	}

	const scales = realRows[0]!.features.map(
		(_, i) => 1 / sd(realRows.map((row) => row.features[i]!)),
	);
	const getClosest = (row: TypeRow, pool: TypeRow[]) => {
		let closest = Infinity;
		for (const other of pool) {
			if (other.p.id === row.p.id) {
				// A player can't be matched with himself in another season
				continue;
			}
			let distance = 0;
			for (const [i, scale] of scales.entries()) {
				distance += ((row.features[i]! - other.features[i]!) * scale) ** 2;
			}
			closest = Math.min(closest, distance);
		}
		return Math.sqrt(closest / scales.length);
	};

	const rows = realRows.map((row) => ({
		row,
		real: getClosest(row, realPool),
		random: getClosest(row, randomRows),
	}));

	// Close enough is what 90% of real players have, compared with other real players
	const cutoff = quantile(
		rows.map((row) => row.real),
		0.9,
	);

	return {
		types: TYPES.map(({ filter, label }) => {
			const matches = rows.filter(({ row }) => filter(row));
			return {
				label,
				n: matches.length,
				random: percent(matches, (row) => row.random <= cutoff),
				real: percent(matches, (row) => row.real <= cutoff),
			};
		}),
		unlikeReal: percent(
			randomRows,
			(row) => getClosest(row, realRows) > cutoff,
		),
	};
};

// Players who missed more games than this can't be league leaders
const LEADER_MIN_GAMES = 0.4;

const TEAMS_PER_LEADER = 3;

// Average minutes per game of the players who play the most. There are fewer of them in smaller leagues, so it's the same kind of players in every season.
export const getLeaderMinutes = (
	players: { gp: number; min: number; teamGp: number }[],
	numTeams: number,
) =>
	mean(
		players
			.filter(({ gp, teamGp }) => gp >= LEADER_MIN_GAMES * teamGp)
			.map(({ gp, min }) => min / gp)
			.toSorted((a, b) => b - a)
			.slice(0, Math.round(numTeams / TEAMS_PER_LEADER)),
	);
