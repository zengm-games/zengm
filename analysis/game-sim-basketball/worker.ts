import { parentPort, workerData } from "node:worker_threads";
import {
	emptyStats,
	PLAYER_STATS,
	type Career,
	type CareerSeason,
	type History,
	type LeagueSeason,
	type MarginResult,
	type NbaResult,
	type OvrResult,
	type Player,
	type PlayoffsResult,
	type RatingResult,
	type Ratings,
	type RealResult,
	type SeasonResult,
	type SeriesResult,
	type Stats,
	type Task,
	TENDENCIES_STATS,
	type TeamSeason,
	type TendenciesResult,
} from "./types.ts";

// So errors show where they are in the actual source code
process.setSourceMapsEnabled(true);

// See bundle.ts for what's in here
const zengm: Record<string, any> = await import(workerData.bundleUrl);
const { g, PHASE, player } = zengm;

const NUM_PLAYERS_PER_TEAM = 13;
const FIRST_REAL_SEASON = 1980;

// Same seed, same random numbers. So as long as player generation doesn't change, every run has the same leagues, and differences are from game sim changes rather than luck.
const seedRandom = (seed: number) => {
	let state = Math.trunc(seed * 1_000_003 + 12_345);
	Math.random = () => {
		// mulberry32
		state = Math.trunc(state + 0x6d_2b_79_f5);
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
	};
};

const randInt = (max: number) => Math.floor(Math.random() * max);

const shuffle = <T>(array: T[]) => {
	const output = [...array];
	for (let i = output.length - 1; i > 0; i--) {
		const j = randInt(i + 1);
		[output[i], output[j]] = [output[j]!, output[i]!];
	}
	return output;
};

const groupBy = <T>(rows: T[], getKey: (row: T) => string | number) => {
	const groups = new Map<string | number, T[]>();
	for (const row of rows) {
		const key = getKey(row);
		const group = groups.get(key);
		if (group) {
			group.push(row);
		} else {
			groups.set(key, [row]);
		}
	}
	return groups;
};

const resetLeague = async (phase: number = PHASE.REGULAR_SEASON) => {
	zengm.resetG();
	await zengm.resetCache({});
	g.setWithoutSavingToDB("phase", phase);

	// So no team is treated as the user's team
	g.setWithoutSavingToDB("spectator", true);
};

const setGameAttributes = (settings: Record<string, unknown>) => {
	for (const [key, value] of Object.entries(settings)) {
		g.setWithoutSavingToDB(key, value);
	}
};

const addStats = (total: any, stats: any) => {
	for (const key of PLAYER_STATS) {
		if (key === "gp") {
			total.gp += stats.min > 0 ? 1 : 0;
		} else {
			total[key] += stats[key] ?? 0;
		}
	}
};

const pickStats = (row: any, getKey = (key: string) => key) => {
	const stats = emptyStats();
	for (const key of PLAYER_STATS) {
		stats[key] = row[getKey(key)] ?? 0;
	}
	return stats;
};

const getValueNoPot = (ratings: Ratings, pos: string, age: number) => {
	return player.value(
		{
			born: { year: g.get("season") - age },
			ratings: [{ ...ratings, pos }],
			stats: [],
		},
		{ noPot: true, ovrMean: 47, ovrStd: 10 },
	);
};

// Turn players into a team that's ready for GameSim, with the same starters an AI team would pick
const makeTeam = async (
	tid: number,
	players: Player[],
	{ keepOrder }: { keepOrder?: boolean } = {},
) => {
	const rows = players.map((p) => ({
		pid: p.pid,
		tid,
		firstName: p.name,
		lastName: "",
		born: { year: g.get("season") - p.age },
		injury: { type: "Healthy", gamesRemaining: 0 },
		ptModifier: 1,
		ratings: [
			{ ...p.ratings, pos: p.pos, fuzz: 0, skills: [], ovrs: undefined },
		],
		stats: [],
		value: 0,
		valueNoPot: getValueNoPot(p.ratings, p.pos, p.age),
		rosterOrder: 0,
	}));

	if (keepOrder) {
		for (const [i, p] of rows.entries()) {
			p.rosterOrder = i;
		}
	} else {
		const rosterOrders = zengm.getRosterOrderByPid(
			rows.map((p) => ({
				pid: p.pid,
				valueNoPot: p.valueNoPot,
				valueNoPotFuzz: p.valueNoPot,
				ratings: { pos: p.ratings[0]!.pos },
			})),
			tid,
			false,
		);
		for (const p of rows) {
			p.rosterOrder = rosterOrders.get(p.pid);
		}
	}

	return zengm.processTeam(
		{ tid, playThroughInjuries: [50, 4] },
		{ won: 0, lost: 0, tied: 0, otl: 0, cid: 0, did: 0 },
		rows,
	);
};

// GameSim changes the teams it's given, so it needs a new copy every time. This is faster than structuredClone.
const copyTeam = (t: any) => ({
	...t,
	compositeRating: { ...t.compositeRating },
	synergy: { ...t.synergy },
	stat: { ...t.stat, ptsQtrs: [...t.stat.ptsQtrs] },
	player: t.player.map((p: any) => ({
		...p,
		compositeRating: { ...p.compositeRating },
		injury: { ...p.injury },
		stat: { ...p.stat },
	})),
});

const simGame = (home: any, away: any, neutralSite = false) => {
	return new zengm.GameSim({
		gid: 0,
		day: 0,
		teams: [copyTeam(home), copyTeam(away)],
		doPlayByPlay: false,
		homeCourtFactor: 1,
		neutralSite,
		allStarGame: false,
		baseInjuryRate: 0,
	}).run().team;
};

const getMargin = (teams: any[]) => teams[0].stat.pts - teams[1].stat.pts;

class StatsTracker {
	readonly teams = new Map<number, { stats: Stats; opp: Stats }>();
	readonly players = new Map<number, Stats>();

	add(teams: any[]) {
		for (const [i, t] of teams.entries()) {
			let row = this.teams.get(t.id);
			if (!row) {
				row = { stats: emptyStats(), opp: emptyStats() };
				this.teams.set(t.id, row);
			}
			addStats(row.stats, t.stat);
			addStats(row.opp, teams[1 - i].stat);

			for (const p of t.player) {
				let stats = this.players.get(p.id);
				if (!stats) {
					stats = emptyStats();
					this.players.set(p.id, stats);
				}
				addStats(stats, p.stat);
			}
		}
	}

	getTeams(): TeamSeason[] {
		return Array.from(this.teams, ([id, row]) => ({ id: String(id), ...row }));
	}
}

const genPlayers = async (): Promise<Player[]> => {
	const teams = zengm.helpers.getTeamsDefault();
	const players = await zengm.createRandomPlayers({
		activeTids: teams.map((t: any) => t.tid),
		onlyFreeAgents: false,
		scoutingLevel: zengm.DEFAULT_LEVEL,
		teams,
	});

	const season = g.get("season");
	return players.map((p: any, pid: number): Player => {
		const row = p.ratings.at(-1);
		const ratings: Ratings = { ovr: row.ovr, pot: row.pot };
		for (const key of zengm.RATINGS) {
			ratings[key] = row[key];
		}
		return {
			pid,
			tid: p.tid,
			name: `Random player ${pid}`,
			age: season - p.born.year,
			rookie: p.draft.year === season - 1,
			ratings,
			pos: row.pos,
		};
	});
};

const makeTeams = async (players: Player[]) => {
	const teams = [];
	const groups = groupBy(
		players.filter((p) => p.tid >= 0),
		(p) => p.tid,
	);
	for (const [tid, roster] of groups) {
		teams.push(await makeTeam(Number(tid), roster));
	}
	return teams;
};

const season = async ({
	numGames,
}: {
	numGames: number;
}): Promise<SeasonResult> => {
	await resetLeague();
	const players = await genPlayers();
	const teams = await makeTeams(players);

	const tracker = new StatsTracker();
	const won: Record<string, number> = {};
	for (let i = 0; i < numGames; i++) {
		const order = shuffle(teams);
		for (let j = 0; j + 1 < order.length; j += 2) {
			const result = simGame(order[j], order[j + 1]);
			tracker.add(result);
			const winner = getMargin(result) > 0 ? result[0] : result[1];
			won[winner.id] = (won[winner.id] ?? 0) + 1;
		}
	}

	const ovrs = new Map(teams.map((t) => [String(t.id), t.ovr]));
	const league: LeagueSeason = {
		season: g.get("season"),
		players: players
			.filter((p) => tracker.players.has(p.pid))
			.map((p) => ({
				id: p.name,
				name: p.name,
				hgt: p.ratings.hgt!,
				age: p.age,
				rookie: p.rookie,
				stats: tracker.players.get(p.pid)!,
			})),
		teams: tracker.getTeams().map((t) => ({ ...t, ovr: ovrs.get(t.id) })),
	};

	return {
		league,
		players,
		winp: Object.fromEntries(
			teams.map((t) => [t.id, (won[t.id] ?? 0) / numGames]),
		),
	};
};

// The best 16 teams play each other both as regular season games and as playoff games. Same teams and same matchups, so the only difference is what the sim does differently in the playoffs.
const playoffs = async ({
	players,
	rounds,
}: {
	players: Player[];
	rounds: number;
}): Promise<PlayoffsResult> => {
	await resetLeague();
	let tids: number[] | undefined;
	const output: Record<string, StatsTracker> = {};
	const margins: Record<string, Record<string, number>> = {};

	for (const key of ["regular0", "regular1", "playoffs"]) {
		await resetLeague(
			key === "playoffs" ? PHASE.PLAYOFFS : PHASE.REGULAR_SEASON,
		);
		let teams = await makeTeams(players);
		tids ??= teams
			.toSorted((a, b) => b.ovr - a.ovr)
			.slice(0, 16)
			.map((t) => t.id);
		teams = teams.filter((t) => tids!.includes(t.id));

		const type = key === "playoffs" ? "playoffs" : "regular";
		output[type] ??= new StatsTracker();
		margins[key] = {};

		// Split the regular season into two halves, so together they have as many games as the playoffs
		const numRounds = key === "playoffs" ? rounds * 2 : rounds;
		for (let round = 0; round < numRounds; round++) {
			for (const [i, home] of teams.entries()) {
				for (const away of teams.slice(i + 1)) {
					const result = simGame(home, away, true);
					output[type].add(result);
					const margin = getMargin(result) / (numRounds * (teams.length - 1));
					margins[key][home.id] = (margins[key][home.id] ?? 0) + margin;
					margins[key][away.id] = (margins[key][away.id] ?? 0) - margin;
				}
			}
		}
	}

	return {
		regular: output.regular!.getTeams(),
		playoffs: output.playoffs!.getTeams(),
		teams: tids!.map((tid) => ({
			regular: [margins.regular0![tid]!, margins.regular1![tid]!],
			playoffs: margins.playoffs![tid]!,
		})),
	};
};

// Best of 7 playoffs, to see how often the better team wins
const series = async ({
	mov,
	players,
	reps,
	winp,
}: {
	mov: Record<string, number>;
	players: Player[];
	reps: number;
	winp: Record<string, number>;
}): Promise<SeriesResult> => {
	await resetLeague(PHASE.PLAYOFFS);
	const teams = await makeTeams(players);
	const cids = new Map(
		zengm.helpers.getTeamsDefault().map((t: any) => [t.tid, t.cid]),
	);
	const conferences = [0, 1].map((cid) =>
		teams
			.filter((t) => cids.get(t.id) === cid)
			.toSorted((a, b) => winp[b.id]! - winp[a.id]!)
			.slice(0, 8),
	);

	const result = { better: 0, total: 0 };
	const playSeries = (a: any, b: any) => {
		const [favorite, underdog] = winp[a.id]! >= winp[b.id]! ? [a, b] : [b, a];
		const won = { favorite: 0, underdog: 0 };
		for (const favoriteHome of [true, true, false, false, true, false, true]) {
			const margin = favoriteHome
				? getMargin(simGame(favorite, underdog))
				: -getMargin(simGame(underdog, favorite));
			won[margin > 0 ? "favorite" : "underdog"] += 1;
			if (won.favorite === 4 || won.underdog === 4) {
				break;
			}
		}

		const [winner, loser] =
			won.favorite === 4 ? [favorite, underdog] : [underdog, favorite];
		result.total += 1;
		result.better += mov[winner.id]! > mov[loser.id]! ? 1 : 0;
		return winner;
	};

	for (let rep = 0; rep < reps; rep++) {
		const finalists = conferences.map((seeds) => {
			let round = [0, 7, 3, 4, 2, 5, 1, 6].map((seed) => seeds[seed]);
			while (round.length > 1) {
				const winners = [];
				for (let i = 0; i < round.length; i += 2) {
					winners.push(playSeries(round[i], round[i + 1]));
				}
				round = winners;
			}
			return round[0];
		});
		playSeries(finalists[0], finalists[1]);
	}

	return result;
};

const addMargin = (result: MarginResult, margin: number) => {
	result.sum += margin;
	result.sumSquares += margin ** 2;
	result.n += 1;
};

// What happens if every player on a team gets +10 in one rating?
const rating = async ({
	numPairs,
	players,
	rating,
}: {
	numPairs: number;
	players: Player[];
	rating: string;
}): Promise<RatingResult> => {
	await resetLeague();

	const improved = players.map((p) => {
		const ratings = {
			...p.ratings,
			[rating]: Math.min(100, p.ratings[rating]! + 10),
		};
		ratings.ovr = player.ovr(ratings);
		return { ...p, ratings };
	});

	const before = await makeTeams(players);
	const after = await makeTeams(improved);

	// team.ovr is on a scale where 50/15 is one point of predicted margin
	const expected = after.reduce(
		(sum, t, i) => sum + ((t.ovr - before[i].ovr) * 15) / 50,
		0,
	);

	const result: RatingResult = {
		sum: 0,
		sumSquares: 0,
		n: 0,
		expected,
		numTeams: before.length,
	};
	for (let pair = 0; pair < numPairs; pair++) {
		const i = randInt(before.length);
		const j = (i + 1 + randInt(before.length - 1)) % before.length;

		// Both teams get their turn being improved, so the difference between the teams cancels out
		const margin1 = getMargin(simGame(after[i], before[j], true));
		const margin2 = -getMargin(simGame(before[i], after[j], true));
		addMargin(result, (margin1 + margin2) / 2);
	}
	return result;
};

const isBig = (p: Player) => p.ratings.hgt! >= 60;
const isSmall = (p: Player) => p.ratings.hgt! <= 42;

// Each function is for one of the 5 players on the court. The bench is the same types of players as the starters.
const numBigs = (num: number) => {
	return Array.from({ length: 5 }, (_, i) => (i < num ? isBig : isSmall));
};
const all = (filter: (p: Player) => boolean) => {
	return Array.from({ length: 5 }, () => filter);
};
const LINEUPS: Record<string, ((p: Player) => boolean)[]> = {
	"0 bigs": numBigs(0),
	"1 big": numBigs(1),
	"2 bigs": numBigs(2),
	"3 bigs": numBigs(3),
	"4 bigs": numBigs(4),
	"5 bigs": numBigs(5),
	"All PG": all(
		(p) => p.pos === "PG" || (p.pos === "G" && p.ratings.drb! >= 60),
	),
	"All C": all(
		(p) => p.pos === "C" || (p.pos === "FC" && p.ratings.hgt! >= 65),
	),
	"All 3-point shooters": all((p) => p.ratings.tp! >= 62),
	"No 3-point shooters": all((p) => p.ratings.tp! <= 35),
	"All ballhandlers": all((p) => p.ratings.drb! > 65 && p.ratings.pss! > 60),
	"No ballhandlers": all((p) => p.ratings.drb! < 50 && p.ratings.pss! < 47),
};

// Every team has players with about these ovrs, so teams only differ by what types of players they have
const LINEUP_OVRS = [64, 62, 60, 58, 56, 54, 52, 50, 49, 48];

const lineup = async ({
	lineup,
	numGames,
	numTeams,
	players,
}: {
	lineup: string;
	numGames: number;
	numTeams: number;
	players: Player[];
}): Promise<MarginResult> => {
	await resetLeague();

	const pickPlayers = (filters: ((p: Player) => boolean)[], tid: number) => {
		const used = new Set<Player>();
		return LINEUP_OVRS.map((ovr, i) => {
			// Look for players with a similar ovr, and get less picky if there are not enough
			for (let maxDiff = 1; ; maxDiff++) {
				const candidates = players.filter(
					(p) =>
						!used.has(p) &&
						Math.abs(p.ratings.ovr! - ovr) <= maxDiff &&
						filters[i % 5]!(p),
				);
				if (candidates.length >= 3 || (maxDiff > 12 && candidates.length > 0)) {
					const p = candidates[randInt(candidates.length)]!;
					used.add(p);
					return { ...p, pid: tid * 1000 + i, tid };
				}
				if (maxDiff > 100) {
					throw new Error(`Not enough players for "${lineup}"`);
				}
			}
		});
	};

	const result: MarginResult = { sum: 0, sumSquares: 0, n: 0 };
	for (let i = 0; i < numTeams; i++) {
		// Shuffle, so the big men are not always the best players
		const t = await makeTeam(0, pickPlayers(shuffle(LINEUPS[lineup]!), 0), {
			keepOrder: true,
		});
		const opponent = await makeTeam(
			1,
			pickPlayers(
				all(() => true),
				1,
			),
			{
				keepOrder: true,
			},
		);

		// Use the average margin per team, since games by the same team are not independent
		let sum = 0;
		for (let j = 0; j < numGames; j++) {
			sum += getMargin(simGame(t, opponent, true));
		}
		addMargin(result, sum / numGames);
	}
	return result;
};

// Champion, or undefined if the season is not over yet
const getChampion = (data: any, season: number): string | undefined => {
	const finals = data.playoffSeries[season]?.at(-1);
	const i = (finals?.wons ?? []).findIndex((won: number) => won >= 4);
	return finals?.abbrevs[i];
};

const nba = async (): Promise<NbaResult> => {
	const data = await zengm.loadData();
	const { stats, teamStats } = await zengm.loadStats();

	const getTeams = (
		season: number,
		seasonType: "playoffs" | "regularSeason",
	): TeamSeason[] => {
		return Object.entries<any>(teamStats[season])
			.filter(([, row]) => row[seasonType])
			.map(([id, row]) => ({
				id,
				stats: pickStats(row[seasonType]),
				opp: {
					...pickStats(
						row[seasonType],
						(key) => `opp${zengm.helpers.upperCaseFirstLetter(key)}`,
					),
					gp: row[seasonType].gp,
					min: row[seasonType].min,
				},
			}));
	};

	const doneSeasons = Object.keys(teamStats)
		.map(Number)
		.filter(
			(season) =>
				season >= FIRST_REAL_SEASON && getChampion(data, season) !== undefined,
		);
	const seasons = new Map(
		doneSeasons.map((season): [number, LeagueSeason] => [
			season,
			{ season, players: [], teams: getTeams(season, "regularSeason") },
		]),
	);

	for (const [slug, allRows] of Object.entries<any[]>(stats)) {
		const bio = data.bios[slug];
		const rows = allRows.filter((row) => !row.playoffs);
		if (!bio || rows.length === 0) {
			continue;
		}
		const rookieSeason = Math.min(...rows.map((row) => row.season));

		// Players have one row for each team they played for
		for (const [season, teamRows] of groupBy(rows, (row) => row.season)) {
			const league = seasons.get(Number(season));
			const total = emptyStats();
			for (const row of teamRows) {
				for (const key of PLAYER_STATS) {
					total[key] += row[key] ?? 0;
				}
			}
			if (!league || total.min === 0) {
				continue;
			}

			const average = (getValue: (row: any) => number) => {
				return (
					teamRows.reduce((sum, row) => sum + getValue(row) * row.min, 0) /
					total.min
				);
			};
			league.players.push({
				id: slug,
				name: bio.name,
				hgt: zengm.heightToRating(bio.height),
				age: league.season - bio.bornYear,
				rookie: league.season === rookieSeason,
				stats: total,
				per: average((row) => row.per ?? 0),
				bpm: average((row) => (row.obpm ?? 0) + (row.dbpm ?? 0)),
				ws: teamRows.reduce(
					(sum, row) => sum + (row.ows ?? 0) + (row.dws ?? 0),
					0,
				),
			});
		}
	}

	return {
		seasons: [...seasons.values()],
		playoffTeams: Object.fromEntries(
			doneSeasons.map((season) => [season, getTeams(season, "playoffs")]),
		),
		series: doneSeasons.flatMap((season) =>
			data.playoffSeries[season].map((matchup: any) => ({
				season,
				ids: matchup.abbrevs,
				won: matchup.wons,
			})),
		),
	};
};

// Sim a real season, using the ratings in real players leagues. Players are on the team they played the most for.
const real = async ({
	rounds,
	season,
}: {
	rounds: number;
	season: number;
}): Promise<RealResult> => {
	await resetLeague();
	const data = await zengm.loadData();
	const { stats } = await zengm.loadStats();
	const { gameAttributes } = await zengm.realRosters.getLeague({
		type: "real",
		season,

		// Other phases are not supported for past seasons
		phase: PHASE.PRESEASON,
		randomDebuts: false,
		randomDebutsKeepCurrent: false,
		realDraftRatings: "rookie",
		realStats: "none",
		includePlayers: false,
	});
	for (const [key, value] of Object.entries(gameAttributes)) {
		if (key.endsWith("Factor") || key === "pace" || key === "threePointers") {
			g.setWithoutSavingToDB(key, value);
		}
	}
	g.setWithoutSavingToDB("season", season);

	const abbrevs: string[] = [];
	const players: (Player & { min: number })[] = [];
	const ovrs: Record<string, number> = {};
	for (const row of data.ratings) {
		if (row.season !== season || !stats[row.slug] || ovrs[row.slug]) {
			continue;
		}
		const statsRows = stats[row.slug].filter(
			(statsRow: any) => statsRow.season === season && !statsRow.playoffs,
		);
		if (statsRows.length === 0) {
			continue;
		}
		const { abbrev } = statsRows.toSorted((a: any, b: any) => b.min - a.min)[0];
		if (!abbrevs.includes(abbrev)) {
			abbrevs.push(abbrev);
		}

		const ratings: Ratings = {};
		for (const key of zengm.RATINGS) {
			ratings[key] = row[key];
		}
		ratings.ovr = player.ovr(ratings);
		ratings.pot = ratings.ovr!;
		ovrs[row.slug] = ratings.ovr!;
		players.push({
			pid: players.length,
			tid: abbrevs.indexOf(abbrev),
			name: row.slug,
			age: season - data.bios[row.slug].bornYear,
			rookie: false,
			ratings,
			pos: player.pos(ratings),
			min: statsRows.reduce((sum: number, row: any) => sum + row.min, 0),
		});
	}

	const rosters = groupBy(players, (p) => p.tid);
	const teams = await makeTeams(
		[...rosters.values()].flatMap((roster) =>
			roster.toSorted((a, b) => b.min - a.min).slice(0, NUM_PLAYERS_PER_TEAM),
		),
	);

	const tracker = new StatsTracker();
	for (let round = 0; round < rounds; round++) {
		for (const [i, t] of teams.entries()) {
			for (const t2 of teams.slice(i + 1)) {
				tracker.add(simGame(t, t2, true));
			}
		}
	}

	return {
		season,
		teams: tracker
			.getTeams()
			.map((t) => ({ ...t, id: abbrevs[Number(t.id)]! })),
		ovrs,
	};
};

// Players have one row for each team they played for. scale is for seasons with fewer than 82 games.
const toCareerSeasons = (
	rows: any[],
	bornYear: number,
	getTeam: (row: any) => string,
	getScale = (_season: number) => 1,
) => {
	const seasons: CareerSeason[] = [];
	for (const [key, teamRows] of groupBy(
		rows.filter((row) => !row.playoffs && row.min > 0),
		(row) => row.season,
	)) {
		const season = Number(key);
		const scale = getScale(season);
		const sum = (getValue: (row: any) => number) =>
			teamRows.reduce((total, row) => total + getValue(row), 0);
		const min = sum((row) => row.min);
		seasons.push({
			season,
			age: season - bornYear,
			team: getTeam(teamRows.toSorted((a, b) => b.min - a.min)[0]),
			gp: scale * sum((row) => row.gp),
			min: scale * min,
			bpm: sum((row) => ((row.obpm ?? 0) + (row.dbpm ?? 0)) * row.min) / min,
			vorp: scale * sum((row) => row.vorp ?? 0),
		});
	}
	return seasons.toSorted((a, b) => a.season - b.season);
};

// Draft picks who never played still count when calculating the value of a draft pick
const addMissingPicks = (
	careers: Career[],
	draftYear: number,
	numPicks: number,
) => {
	const picks = new Set(
		careers
			.filter((career) => career.draftYear === draftYear)
			.map((career) => career.pick),
	);
	for (let pick = 1; pick <= numPicks; pick++) {
		if (!picks.has(pick)) {
			careers.push({ name: "?", draftYear, pick, seasons: [] });
		}
	}
};

const isMvp = (award: any) =>
	award.shortName === "MVP" && (award.rank ?? 1) === 1;

const nbaCareers = async (): Promise<History> => {
	const data = await zengm.loadData();
	const { stats, teamStats } = await zengm.loadStats();

	// BPM needs stats that weren't tracked until 1974
	const firstSeason = 1974;
	const seasons = Object.keys(teamStats)
		.map(Number)
		.filter(
			(season) =>
				season >= firstSeason && getChampion(data, season) !== undefined,
		);
	const lastSeason = Math.max(...seasons);

	const scales: Record<number, number> = {};
	const teams: History["teams"] = [];
	for (const season of seasons) {
		const champion = getChampion(data, season);
		let maxGp = 0;
		for (const [team, row] of Object.entries<any>(teamStats[season])) {
			const { gp, oppPts, pts } = row.regularSeason;
			maxGp = Math.max(maxGp, gp);
			teams.push({
				season,
				team,
				mov: (pts - oppPts) / gp,
				pts: pts / gp,
				champion: team === champion,
			});
		}
		scales[season] = Math.max(1, 82 / maxGp);
	}

	const firstRoundLengths: Record<string, number> = {};
	for (const [season, picks] of Object.entries<any[]>(data.draftPicks)) {
		firstRoundLengths[season] = picks.filter((dp) => dp.round === 1).length;
	}

	const careers: Career[] = [];
	const mvps: History["mvps"] = [];
	for (const [slug, bio] of Object.entries<any>(data.bios)) {
		const allSeasons = toCareerSeasons(
			stats[slug] ?? [],
			bio.bornYear,
			(row) => row.abbrev,
			(season) => scales[season] ?? 1,
		);
		if (allSeasons.length === 0 || allSeasons[0]!.season < firstSeason) {
			continue;
		}
		const pick =
			bio.draftRound === 1
				? bio.draftPick
				: bio.draftRound === 2
					? firstRoundLengths[bio.draftYear]! + bio.draftPick
					: undefined;
		careers.push({
			name: bio.name,

			// Undrafted players sometimes play somewhere else for a while first
			draftYear: pick === undefined ? allSeasons[0]!.season - 1 : bio.draftYear,
			pick,
			seasons: allSeasons.filter((row) => row.season <= lastSeason),
		});

		for (const award of data.awards[slug] ?? []) {
			if (isMvp(award)) {
				mvps.push({
					season: award.season,
					name: bio.name,
					age: award.season - bio.bornYear,
				});
			}
		}
	}

	for (const [season, picks] of Object.entries<any[]>(data.draftPicks)) {
		if (Number(season) >= firstSeason && Number(season) < lastSeason) {
			addMissingPicks(
				careers,
				Number(season),
				picks.filter((dp) => dp.round <= 2).length,
			);
		}
	}

	return { firstSeason, lastSeason, careers, teams, mvps };
};

// Play many seasons of the actual game, including drafts, contracts, trades, and injuries. This needs a worker that hasn't done anything else, because other tasks use a fake database.
const careers = async ({
	numSeasons,
}: {
	numSeasons: number;
}): Promise<History> => {
	const { api, idb } = zengm;
	idb.meta = await zengm.connectMeta();

	// Hide "Auto play done" messages
	console.log = () => {};

	const firstSeason = 2001;
	await api.main.createLeague(
		{
			name: "Scorecard",
			tid: 0,
			file: undefined,
			url: undefined,
			shuffleRosters: false,
			importLid: undefined,
			getLeagueOptions: undefined,
			keptKeys: [],
			confs: zengm.DEFAULT_CONFS,
			divs: zengm.DEFAULT_DIVS,
			teamsFromInput: zengm.helpers.addPopRank(zengm.helpers.getTeamsDefault()),
			settings: {
				...zengm.getDefaultSettings(),

				// So no team is treated as the user's team
				spectator: true,

				// Box scores use a lot of memory
				saveOldBoxScores: { pastSeasons: 0 },
			},
			fromFile: {
				gameAttributes: undefined,
				hasRookieContracts: true,
				maxGid: undefined,
				startingSeason: undefined,
				teams: undefined,
				version: undefined,
			},
			startingSeasonFromInput: String(firstSeason),
			leagueCreationID: "scorecard",
		},
		{},
	);

	for (let i = 0; i < numSeasons; i++) {
		await zengm.startAutoPlay(g.get("season") + 1, PHASE.PRESEASON, {});
		parentPort!.postMessage({ progress: (i + 1) / numSeasons });
	}
	await idb.cache.flush();
	const lastSeason = firstSeason + numSeasons - 1;

	const numPlayoffRounds = g.get("numGamesPlayoffSeries", lastSeason).length;
	const champions = new Set<string>();
	for (const row of await idb.league.getAll("teamSeasons")) {
		if (row.playoffRoundsWon === numPlayoffRounds) {
			champions.add(`${row.season}_${row.tid}`);
		}
	}
	const teams = (await idb.league.getAll("teamStats"))
		.filter((row: any) => !row.playoffs && row.gp > 0)
		.map((row: any) => ({
			season: row.season,
			team: String(row.tid),
			mov: (row.pts - row.oppPts) / row.gp,
			pts: row.pts / row.gp,
			champion: champions.has(`${row.season}_${row.tid}`),
		}));

	const mvps: History["mvps"] = [];
	const output: Career[] = [];
	for (const p of await idb.league.getAll("players")) {
		if (p.draft.year > lastSeason) {
			continue;
		}
		const name = `Random player ${p.pid}`;

		for (const award of p.awards ?? []) {
			if (isMvp(award)) {
				mvps.push({
					season: award.season,
					name,
					age: award.season - p.born.year,
				});
			}
		}

		// Ratings can change during a season from an injury, but only use the ones from the start of the season
		const ratings = new Map<number, any>();
		for (const row of p.ratings) {
			if (row.season >= p.draft.year && !ratings.has(row.season)) {
				ratings.set(row.season, row);
			}
		}

		output.push({
			name,
			draftYear: p.draft.year,
			pick:
				p.draft.round > 0 ? 30 * (p.draft.round - 1) + p.draft.pick : undefined,
			seasons: toCareerSeasons(p.stats, p.born.year, (row) => String(row.tid)),
			ratings: Array.from(ratings.values(), (row) => ({
				season: row.season,
				age: row.season - p.born.year,
				ovr: row.ovr,
				pot: row.pot,
			})),
		});
	}

	for (let season = firstSeason; season <= lastSeason; season++) {
		addMissingPicks(output, season, 60);
	}

	return { firstSeason, lastSeason, careers: output, teams, mvps };
};

// Many games between random players teams, for fitting the ovr formulas in ovr.ts
const ovr = async ({
	numGames,
	numRosters,
	playoffs,
	settings,
	shuffled,
}: {
	numGames: number;
	numRosters: number;
	playoffs: boolean;
	settings: Record<string, unknown>;
	shuffled: boolean;
}): Promise<OvrResult> => {
	await resetLeague();
	setGameAttributes(settings);
	const getOvr = (p: Player) => p.ratings.ovr!;
	const players = (await genPlayers())
		.filter((p) => p.tid >= 0)
		.toSorted((a, b) => getOvr(b) - getOvr(a));
	if (playoffs) {
		g.setWithoutSavingToDB("phase", PHASE.PLAYOFFS);
	}

	const keys: string[] = zengm.RATINGS;
	const ratings: number[] = [];
	const ovrs: number[] = [];
	const games: number[] = [];
	for (let i = 0; i < numRosters; i++) {
		const numTeams = new Set(players.map((p) => p.tid)).size;
		const rosters = shuffled
			? groupBy(
					shuffle(players.slice(0, numTeams * NUM_PLAYERS_PER_TEAM)).map(
						(p, j) => ({ ...p, tid: j % numTeams }),
					),
					(p) => p.tid,
				)
			: groupBy(players, (p) => p.tid);

		const firstIndex = ovrs.length / NUM_PLAYERS_PER_TEAM;
		const teams: { index: number; t: any }[] = [];
		for (const [tid, roster] of rosters) {
			const sorted = roster
				.toSorted((a, b) => getOvr(b) - getOvr(a))
				.slice(0, NUM_PLAYERS_PER_TEAM);
			for (const p of sorted) {
				for (const key of keys) {
					ratings.push(p.ratings[key]!);
				}
				ovrs.push(getOvr(p));
			}
			teams.push({
				index: firstIndex + teams.length,
				t: await makeTeam(Number(tid), sorted),
			});
		}

		for (let j = 0; j < numGames; j++) {
			const order = shuffle(teams);
			for (let k = 0; k + 1 < order.length; k += 2) {
				const [home, away] = [order[k]!, order[k + 1]!];
				const margin = getMargin(simGame(home.t, away.t, true));
				games.push(home.index, away.index, margin);
			}
		}
	}

	return {
		keys,
		ratings: Float32Array.from(ratings),
		ovrs: Float32Array.from(ovrs),
		games: Float32Array.from(games),
	};
};

// League averages with different settings, for tendencies.ts
const tendencies = async ({
	numGames,
	settings,
}: {
	numGames: number;
	settings: Record<string, unknown>;
}): Promise<TendenciesResult> => {
	await resetLeague();
	setGameAttributes(settings);
	const teams = await makeTeams(await genPlayers());

	const total: Record<string, number> = Object.fromEntries(
		TENDENCIES_STATS.map((key) => [key, 0]),
	);
	for (let i = 0; i < numGames; i++) {
		const [home, away] = shuffle(teams);
		for (const t of simGame(home, away)) {
			for (const key of TENDENCIES_STATS) {
				total[key]! += key === "gp" ? 1 : t.stat[key];
			}
		}
	}
	return total as TendenciesResult;
};

const TASKS: Record<Task["type"], (task: any) => Promise<unknown>> = {
	careers,
	lineup,
	nba,
	nbaCareers,
	ovr,
	playoffs,
	rating,
	real,
	season,
	series,
	tendencies,
};

parentPort!.on("message", async (task: Task) => {
	if ("seed" in task) {
		seedRandom(task.seed);
	}
	try {
		parentPort!.postMessage({ result: await TASKS[task.type](task) });
	} catch (error) {
		parentPort!.postMessage({ error });
	}
});
