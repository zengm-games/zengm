import { workerData } from "node:worker_threads";
import type { Player, Ratings } from "./types.ts";

// Making teams and simming games with the actual source code. This only works in a worker thread started by Pool.

// So errors show where they are in the actual source code
process.setSourceMapsEnabled(true);

// See bundle.ts for what's in here
export const zengm: Record<string, any> = await import(workerData.bundleUrl);
const { g, PHASE, player } = zengm;

// Same seed, same random numbers. So as long as player generation doesn't change, every run has the same leagues, and differences are from game sim changes rather than luck.
export const seedRandom = (seed: number) => {
	let state = Math.trunc(seed * 1_000_003 + 12_345);
	Math.random = () => {
		// mulberry32
		state = Math.trunc(state + 0x6d_2b_79_f5);
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
	};
};

export const randInt = (max: number) => Math.floor(Math.random() * max);

export const shuffle = <T>(array: T[]) => {
	const output = [...array];
	for (let i = output.length - 1; i > 0; i--) {
		const j = randInt(i + 1);
		[output[i], output[j]] = [output[j]!, output[i]!];
	}
	return output;
};

export const groupBy = <T>(rows: T[], getKey: (row: T) => string | number) => {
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

export const resetLeague = async (phase: number = PHASE.REGULAR_SEASON) => {
	zengm.resetG();
	await zengm.resetCache({});
	g.setWithoutSavingToDB("phase", phase);

	// So no team is treated as the user's team
	g.setWithoutSavingToDB("spectator", true);
};

export const setGameAttributes = (settings: Record<string, unknown>) => {
	for (const [key, value] of Object.entries(settings)) {
		g.setWithoutSavingToDB(key, value);
	}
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
export const makeTeam = async (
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
		valueNoPot: p.valueNoPot ?? getValueNoPot(p.ratings, p.pos, p.age),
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

export const simGame = (home: any, away: any, neutralSite = false) => {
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

// Only this many players can play in a game, and a team needs at least this many
const MAX_NUM_ACTIVE = 13;
const MIN_NUM_ACTIVE = 8;

// For real players who missed games. availability is pid -> probability of playing in each game.
export const pickActivePlayers = (
	t: any,
	availability: Map<number, number>,
) => {
	let active: any[] = [];
	for (let attempt = 0; attempt < 20; attempt++) {
		active = t.player.filter(
			(p: any) => Math.random() < availability.get(p.id)!,
		);
		if (active.length >= MIN_NUM_ACTIVE) {
			break;
		}
	}
	if (active.length < MIN_NUM_ACTIVE) {
		active = t.player;
	}
	return { ...t, player: active.slice(0, MAX_NUM_ACTIVE) };
};

// Random matchups, as indexes of the home and away team. Every team plays numGames games, or a few more if there is an odd number of teams.
export const genMatchups = function* (
	numTeams: number,
	numGames: number,
): Generator<[number, number]> {
	const indexes = Array.from({ length: numTeams }, (_, i) => i);
	for (let i = 0; i < numGames; i++) {
		const order = shuffle(indexes);
		if (numTeams % 2 === 1) {
			// Someone has to play twice
			order.push(randInt(numTeams - 1));
		}
		for (let j = 0; j < numTeams; j += 2) {
			const home = order[j]!;
			const away = order[j + 1]!;
			yield [home, away === home ? (home + 1) % numTeams : away];
		}
	}
};

export const genPlayers = async (): Promise<Player[]> => {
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
			height: p.hgt,
			age: season - p.born.year,
			rookie: p.draft.year === season - 1,
			ratings,
			pos: row.pos,
		};
	});
};

export const makeTeams = async (players: Player[]) => {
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
