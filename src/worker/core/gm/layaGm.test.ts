import { afterEach, assert, beforeEach, test, vi } from "vitest";
import { PHASE } from "../../../common/constants.ts";
import type { LayaGmContext } from "../../../common/layaGm.ts";
import { mockIDBLeague, resetCache, resetG } from "../../../test/helpers.ts";
import { idb } from "../../db/index.ts";
import { g } from "../../util/index.ts";
import {
	detectCandidates,
	readAnswers,
	runGmNarrative,
} from "./narrative.basketball.ts";
import { formatStoryText } from "./narrativeTemplates.basketball.ts";
import { getLayaLog, resetLayaLog } from "./layaLog.ts";
import { resetLayaServerStateForTests } from "./layaServer.ts";
import {
	runGmDay,
	getAutoSignHints,
	getTradeHints,
} from "./runGmDay.basketball.ts";

beforeEach(async () => {
	resetG();
	resetLayaLog();
	// La sonde serveur est memoisee pour la session du worker : sans reset, un
	// test « serveur absent » condamne les tests suivants (repli 60 s).
	resetLayaServerStateForTests();
	await resetCache({});
	// Serveur GM absent par defaut dans les tests : fetch echoue.
	vi.stubGlobal(
		"fetch",
		vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
	);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

const makePlayer = (pid: number, tid: number, ovr = 80, draftYear = 2010) => ({
	id: pid,
	pid,
	tid,
	name: `Player ${pid}`,
	born: { year: 1995, loc: "USA" },
	ratings: [{ ovr, season: 2016, fuzz: 0, skills: [], potentials: [] }],
	injury: { type: "Healthy", gamesRemaining: 0 },
	contracts: [
		{
			type: "unknown",
			start: 2016,
			amounts: [5000, 5000],
			payments: [],
		},
	],
	draft: { year: draftYear },
	watch: 0,
});

const makeTeam = (tid: number) => ({
	tid,
	abbrev: `T${tid}`,
	region: `Region ${tid}`,
	name: `Team ${tid}`,
	disabled: false,
	strategy: "contending",
	cid: 0,
	did: 0,
});

const makeTeamSeason = (tid: number, won: number, lost: number) => ({
	tid,
	season: 2016,
	won,
	lost,
});

test("detectCandidates : big game, triple-double, breakout rookie et negligé", async () => {
	await resetCache({
		teams: [makeTeam(1), makeTeam(2)],
		players: [makePlayer(100, 1, 90, 2016)],
		teamSeasons: [makeTeamSeason(1, 40, 20), makeTeamSeason(2, 20, 40)],
	});

	const results: any[] = [
		{
			gid: 1,
			day: 3,
			team: [
				{
					id: 1,
					stat: { pts: 120, opp: 80 },
					player: [
						{
							id: 100,
							name: "Star Player",
							stat: { pts: 50, trb: 12, ast: 11 },
						},
						{
							id: 101,
							name: "Solid Player",
							stat: { pts: 18, trb: 4, ast: 2 },
						},
					],
				},
				{ id: 2, stat: { pts: 80, opp: 120 }, player: [] },
			],
		},
	];

	const candidates = await detectCandidates(results);
	const kinds = candidates.map((c) => c.kind);

	assert.ok(kinds.includes("bigGame"), "50 pts -> bigGame");
	assert.ok(kinds.includes("tripleDouble"), "50/12/11 -> tripleDouble");
	assert.ok(
		kinds.includes("rookieBreakout"),
		"rookie (draft 2016) a 50 pts -> rookieBreakout",
	);
	assert.ok(kinds.includes("bigWin"), "marge de 40 -> bigWin");

	// Journee ordinaire : aucun candidat.
	const quiet = await detectCandidates([
		{
			gid: 2,
			day: 4,
			team: [
				{
					id: 1,
					stat: { pts: 100, opp: 95 },
					player: [
						{ id: 100, name: "Star Player", stat: { pts: 22, trb: 5, ast: 4 } },
					],
				},
				{ id: 2, stat: { pts: 95, opp: 100 }, player: [] },
			],
		},
	]);
	assert.equal(quiet.length, 0);
});

test("readAnswers : noul/seuil et ton par defaut", () => {
	assert.deepEqual(
		readAnswers({
			news: { type: "noul", noul: 0.9, confidence: 0.8 },
			hype: { type: "score", score: 7.2, confidence: 0.5 },
			tone: { type: "choice", choice: "dramatic", confidence: 0.6 },
		}),
		{ newsworthy: true, hype: 7.2, tone: "dramatic" },
	);
	assert.deepEqual(readAnswers({}), {
		newsworthy: false,
		hype: 0,
		tone: "hyped",
	});
	assert.deepEqual(
		readAnswers({ news: { type: "noul", noul: 0.2, confidence: 0.8 } }),
		{ newsworthy: false, hype: 0, tone: "hyped" },
	);
});

test("templates : rendu deterministe par ton", () => {
	const slots = {
		link: '<a href="/l/1/player/100">Star Player</a>',
		name: "Star Player",
		pts: 50,
		trb: 12,
		ast: 11,
		winnerLink: '<a href="/l/1/roster/T1">Region 1 Team 1</a>',
		winnerName: "Region 1 Team 1",
		loserLink: '<a href="/l/1/roster/T2">Region 2 Team 2</a>',
		loserName: "Region 2 Team 2",
		margin: 40,
	};
	const hyped = formatStoryText("bigGame", "hyped", slots);
	assert.ok(hyped.includes("Star Player goes off for 50 points"));
	assert.ok(hyped.includes("50 points, 12 rebounds and 11 assists"));
	// Deux appels, meme sortie (aucune alea dans les templates).
	assert.equal(hyped, formatStoryText("bigGame", "hyped", slots));
	assert.notEqual(hyped, formatStoryText("bigGame", "analytical", slots));
});

test("runGmNarrative : serveur absent -> aucun article, aucune exception", async () => {
	Object.assign(g, { phase: PHASE.REGULAR_SEASON });
	await runGmNarrative([
		{
			gid: 1,
			day: 3,
			team: [
				{
					id: 1,
					stat: { pts: 130, opp: 80 },
					player: [
						{ id: 100, name: "Star", stat: { pts: 51, trb: 2, ast: 2 } },
					],
				},
				{ id: 2, stat: { pts: 80, opp: 130 }, player: [] },
			],
		},
	] as any);
	assert.equal((await idb.cache.events.getAll()).length, 0);
});

test("runGmNarrative : article publie via logEvent quand le serveur note le candidat", async () => {
	await resetCache({
		teams: [makeTeam(1), makeTeam(2)],
		players: [makePlayer(100, 1, 90)],
		teamSeasons: [makeTeamSeason(1, 40, 20), makeTeamSeason(2, 20, 40)],
	});
	Object.assign(g, { phase: PHASE.REGULAR_SEASON });

	vi.stubGlobal(
		"fetch",
		vi.fn((url: any) => {
			const path = String(url).replace(/^https?:\/\/[^/]+/, "");
			if (path === "/ping") {
				return Promise.resolve({
					ok: true,
					json: () =>
						Promise.resolve({
							ok: true,
							ready: true,
							backend: "laya",
							modelVersion: null,
							adapterVersion: "",
							loadError: null,
							loadSeconds: null,
						}),
				});
			}
			if (path === "/score") {
				return Promise.resolve({
					ok: true,
					json: () =>
						Promise.resolve({
							answers: {
								"bigGame-100-1": {
									news: { type: "noul", noul: 0.95, confidence: 0.8 },
									hype: { type: "score", score: 8.5, confidence: 0.5 },
									tone: { type: "choice", choice: "hyped", confidence: 0.6 },
								},
							},
						}),
				});
			}
			return Promise.reject(new Error(`unexpected url ${url}`));
		}),
	);

	await runGmNarrative([
		{
			gid: 1,
			day: 3,
			team: [
				{
					id: 1,
					stat: { pts: 120, opp: 80 },
					player: [
						{ id: 100, name: "Star", stat: { pts: 50, trb: 2, ast: 2 } },
					],
				},
				{ id: 2, stat: { pts: 80, opp: 120 }, player: [] },
			],
		},
	] as any);

	const events = await idb.cache.events.getAll();
	assert.equal(events.length, 1);
	const story = events[0]!;
	assert.equal(story.type, "story");
	assert.ok(story.text?.includes("50 points") ?? false);
});

test("runGmDay : laya off -> strictement no-op", async () => {
	const fetchMock = vi.fn();
	vi.stubGlobal("fetch", fetchMock);
	await runGmDay([] as any);
	assert.equal(fetchMock.mock.calls.length, 0);
	assert.equal(getTradeHints(), undefined);
	assert.deepEqual(getLayaLog().passes, []);
	assert.deepEqual(getLayaLog().notices, []);
});

test("runGmDay : serveur absent -> comportement natif preserve", async () => {
	await resetCache({
		teams: [makeTeam(0), makeTeam(1)],
		players: [makePlayer(100, 1, 80)],
		teamSeasons: [makeTeamSeason(1, 12, 58)],
	});
	Object.assign(g, { laya: "on", phase: PHASE.REGULAR_SEASON });
	await runGmDay([] as any);
	assert.equal(getTradeHints(), undefined);
	// Les regles locales ont tourne, mais le journal le dit explicitement.
	const log = getLayaLog();
	assert.deepEqual(log.passes, []);
	assert.equal(log.notices.length, 1);
	assert.match(log.notices[0]!.text, /Serveur GM injoignable ou muet/);
});

test("runGmDay : decisions laya appliquees (strategie + hints)", async () => {
	await resetCache({
		teams: [makeTeam(0), makeTeam(1), makeTeam(2)],
		players: [
			makePlayer(100, 1, 75),
			makePlayer(101, 1, 80),
			makePlayer(200, 2, 82),
			makePlayer(201, 2, 78),
		],
		teamSeasons: [makeTeamSeason(1, 12, 58), makeTeamSeason(2, 12, 58)],
	});
	Object.assign(g, { laya: "on", phase: PHASE.REGULAR_SEASON });

	vi.stubGlobal(
		"fetch",
		vi.fn((url: any) => {
			const path = String(url).replace(/^https?:\/\/[^/]+/, "");
			if (path === "/ping") {
				return Promise.resolve({
					ok: true,
					json: () =>
						Promise.resolve({
							ok: true,
							ready: true,
							backend: "laya",
							modelVersion: null,
							adapterVersion: "",
							loadError: null,
							loadSeconds: null,
						}),
				});
			}
			if (path === "/decide") {
				return Promise.resolve({
					ok: true,
					json: () =>
						Promise.resolve({
							answers: [
								{
									teamId: 1,
									decision: {
										schema: "zengm2d.gm-decision.v1",
										adapterVersion: "laya-gm-adapter-1.0.0",
										decision: {
											strategy: "rebuild",
											tradeFocus: "picks",
											capMove: "stand_pat",
											rotation: "develop_youth",
										},
										source: "laya",
										latencyMs: 12,
										note: "",
										confidences: {},
									},
								},
								{
									teamId: 2,
									decision: null,
									error: "contexte invalide : test",
								},
							],
						}),
				});
			}
			return Promise.reject(new Error(`unexpected url ${url}`));
		}),
	);

	await runGmDay([] as any);

	// Equipe 1 : decision laya validee -> strategy + hints.
	const team1 = (await idb.cache.teams.get(1))!;
	assert.equal(team1.strategy, "rebuilding");
	const tradeHints = getTradeHints();
	assert.ok(tradeHints);
	assert.equal(tradeHints[1]!.tradeFocus, "picks");
	const rotationHints = getAutoSignHints();
	assert.ok(rotationHints);
	assert.equal(rotationHints[1]!, "develop_youth");

	// Equipe 2 : decision absente -> repli regles locales (source rules).
	const team2 = (await idb.cache.teams.get(2))!;
	assert.equal(team2.strategy, "rebuilding"); // 12-58 -> rulesDecision = rebuild
	assert.equal(tradeHints[2]!.tradeFocus, "picks");

	// Journal : une passe, les 2 equipes evaluees, source tracee par equipe.
	const log = getLayaLog();
	assert.equal(log.passes.length, 1);
	const pass = log.passes[0]!;
	assert.equal(pass.season, g.get("season"));
	assert.equal(pass.phaseText, "regular season");
	assert.equal(pass.teams, 2);
	assert.equal(pass.decisions.length, 2);
	assert.equal(pass.decisions[0]!.tid, 1);
	assert.equal(pass.decisions[0]!.abbrev, "T1");
	assert.equal(pass.decisions[0]!.source, "laya");
	assert.equal(pass.decisions[0]!.strategy, "rebuild");
	assert.equal(pass.decisions[0]!.tradeFocus, "picks");
	assert.equal(pass.decisions[0]!.note, undefined);
	assert.equal(pass.decisions[0]!.changedStrategy, true);
	assert.equal(pass.decisions[1]!.tid, 2);
	assert.equal(pass.decisions[1]!.source, "rules");
	assert.match(pass.decisions[1]!.note ?? "", /contexte invalide/);
	assert.deepEqual(log.notices, []);
});

test("runGmDay : garde-fou metier rejoue cote moteur (rebuild a 74% refuse)", async () => {
	await resetCache({
		teams: [makeTeam(0), makeTeam(1)],
		players: [makePlayer(100, 1, 90)],
		teamSeasons: [makeTeamSeason(1, 50, 18)],
	});
	Object.assign(g, { laya: "on", phase: PHASE.REGULAR_SEASON });

	vi.stubGlobal(
		"fetch",
		vi.fn((url: any) => {
			const path = String(url).replace(/^https?:\/\/[^/]+/, "");
			if (path === "/ping") {
				return Promise.resolve({
					ok: true,
					json: () =>
						Promise.resolve({
							ok: true,
							ready: true,
							backend: "laya",
							modelVersion: null,
							adapterVersion: "",
							loadError: null,
							loadSeconds: null,
						}),
				});
			}
			if (path === "/decide") {
				return Promise.resolve({
					ok: true,
					json: () =>
						Promise.resolve({
							answers: [
								{
									teamId: 1,
									decision: {
										schema: "zengm2d.gm-decision.v1",
										adapterVersion: "laya-gm-adapter-1.0.0",
										decision: {
											strategy: "rebuild", // absurde a 50-18 -> garde-fou
											tradeFocus: "none",
											capMove: "stand_pat",
											rotation: "win_now",
										},
										source: "laya",
										latencyMs: 12,
										note: "",
										confidences: {},
									},
								},
							],
						}),
				});
			}
			return Promise.reject(new Error(`unexpected url ${url}`));
		}),
	);

	await runGmDay([] as any);

	// Le repli regles produit contend, pas rebuild.
	const team1 = (await idb.cache.teams.get(1))!;
	assert.equal(team1.strategy, "contending");

	// Journal : decision laya refusee -> tracee comme repli regles avec motif.
	const log = getLayaLog();
	assert.equal(log.passes.length, 1);
	assert.equal(log.passes[0]!.decisions.length, 1);
	assert.equal(log.passes[0]!.decisions[0]!.source, "rules");
	assert.equal(log.passes[0]!.decisions[0]!.strategy, "contend");
	assert.match(log.passes[0]!.decisions[0]!.note ?? "", /garde-fou metier/);
});

// Garde : les contextes construits respectent le contrat v1 (utilise indirectement
// par runGmDay via buildFranchiseContexts).
test("contexte franchise : conforme au contrat gm-context.v1", async () => {
	await resetCache({
		teams: [makeTeam(1)],
		players: [makePlayer(100, 1, 90)],
		teamSeasons: [makeTeamSeason(1, 50, 18)],
	});
	Object.assign(g, { phase: PHASE.REGULAR_SEASON });

	const { buildFranchiseContext } =
		await import("./franchiseContext.basketball.ts");
	const ctx: LayaGmContext = await buildFranchiseContext(
		(await idb.cache.teams.get(1))!,
		7,
	);

	assert.equal(ctx.schema, "zengm2d.gm-context.v1");
	assert.equal(ctx.teamId, 1);
	assert.equal(ctx.record.wins, 50);
	assert.equal(ctx.record.losses, 18);
	assert.ok(Math.abs(ctx.winPct - 50 / 68) < 0.001);
	assert.equal(ctx.roster.size, 1);
	assert.equal(ctx.roster.starOvr, 70);
	assert.equal(ctx.roster.injuredCount, 0);
	assert.equal(ctx.finances.overTax, false);
	assert.equal(ctx.phase, "regular");
	assert.equal(ctx.seed, 7);
	// Le cache de test est vide au demarrage (mockIDBLeague garantit l'init).
	assert.ok(mockIDBLeague() !== undefined);
});
