/**
 * Test d'equivalence : le play-by-play traduit depuis le moteur 2D doit, une
 * fois traite par la VRAIE fonction UI (`processLiveGameEvents.basketball`),
 * produire exactement le box score du moteur 2D.
 *
 * C'est le test qui autorise a regarder un match simule en 2D dans l'UI ZenGM :
 * il couvre les statistiques (canal `stat`), les points par periode, le +/-,
 * l'ordre des equipes et le fait que chaque evenement produit un texte.
 */
import { assert, beforeAll, test } from "vitest";
import { COMPOSITE_WEIGHTS } from "../../../common/constants.ts";
import { resetG } from "../../../test/helpers.ts";
import { processLiveGameEvents } from "../../../ui/util/processLiveGameEvents.ts";
import { g } from "../../util/index.ts";
import { player, team } from "../index.ts";
import {
	simulateFromReplay,
	zengm2dResult,
	type Zengm2dReplayDescriptor,
} from "./zengm2dBridge.basketball.ts";
import {
	buildPlayByPlay,
	PlayByPlayTranslator,
} from "./zengm2dPlayByPlay.basketball.ts";
import { MatchSimulation } from "../../../../zengm2d/engine/src/simulation.ts";
import type { CoachingCommand } from "../../../../zengm2d/engine/src/coaching.ts";
import {
	gameResultsFromMatchResult,
	prepareZengm2dMatch,
} from "./zengm2dBridge.basketball.ts";

const makePlayer = (pid: number, strength: number) => {
	const stat: Record<string, number> = {};
	for (const key of player.stats.raw) {
		if (key !== "minAvailable") {
			stat[key] = 0;
		}
	}
	const compositeRating: Record<string, number> = {};
	for (const key of Object.keys(COMPOSITE_WEIGHTS)) {
		compositeRating[key] = 0.5 + strength;
	}
	return {
		id: pid,
		name: `Player ${pid}`,
		pos: "PG",
		jerseyNumber: pid,
		heightInMeters: 2,
		injured: false,
		newInjury: false,
		injury: { gamesRemaining: 0, playingThrough: false },
		skills: [],
		compositeRating,
		stat,
	};
};

const makeTeam = (tid: number, strength: number) => {
	const stat: Record<string, any> = {};
	for (const key of team.stats.raw) {
		if (!key.startsWith("opp")) {
			stat[key] = 0;
		}
	}
	stat.ba = 0;
	stat.ptsQtrs = [0];
	return {
		id: tid,
		abbrev: `T${tid}`,
		region: `Region ${tid}`,
		name: `Team ${tid}`,
		ovr: 50,
		won: 0,
		lost: 0,
		tied: undefined,
		otl: undefined,
		pace: 100,
		stat,
		player: Array.from({ length: 10 }, (_, i) =>
			makePlayer(tid * 100 + i, strength),
		),
	};
};

let descriptor: Zengm2dReplayDescriptor;
let engineResult: ReturnType<typeof simulateFromReplay>;

/** Contres subis par joueur (colonne "ba" de ZenGM), deduits des evenements. */
const blockedAgainst = new Map<number, number>();

beforeAll(async () => {
	resetG();
	const results = (await zengm2dResult({
		gid: 91,
		day: 5,
		teams: [makeTeam(0, 0.1), makeTeam(1, 0)],
		homeCourtFactor: 1,
		neutralSite: false,
	})) as any;
	descriptor = results.zengm2d as Zengm2dReplayDescriptor;
	engineResult = simulateFromReplay(descriptor);
	blockedAgainst.clear();
	for (const event of engineResult.events) {
		if (event.type === "BLOCK" && event.targetId !== undefined) {
			blockedAgainst.set(
				event.targetId,
				(blockedAgainst.get(event.targetId) ?? 0) + 1,
			);
		}
	}
});

/**
 * Box score initial tel que le worker l'envoie a l'UI : stats a zero, ordre des
 * equipes inverse (l'equipe a domicile s'affiche en bas).
 */
const makeInitialBoxScore = (engine = engineResult) => {
	const teams = [...engine.boxScore.teams].reverse().map((t) => {
		const stat: Record<string, number> = {};
		for (const key of team.stats.raw) {
			if (!key.startsWith("opp")) {
				stat[key] = 0;
			}
		}
		stat.ba = 0;
		return {
			...t,
			...stat,
			ptsQtrs: [] as number[],
			players: t.players.map((p) => {
				const pStat: Record<string, number> = {};
				for (const key of player.stats.raw) {
					if (key !== "minAvailable") {
						pStat[key] = 0;
					}
				}
				return {
					...p,
					...pStat,
					pm: 0,
					inGame: false,
					injury: { type: "Healthy", gamesRemaining: 0 },
				};
			}),
		};
	});

	return {
		gid: 91,
		numPeriods: g.get("numPeriods"),
		gameOver: false,
		quarter: "",
		overtime: "",
		time: "12:00",
		teams,
	} as any;
};
/** Stat cles du canal `stat` que l'UI applique au box score. */
const STAT_KEYS = [
	"min",
	"fg",
	"fga",
	"tp",
	"tpa",
	"ft",
	"fta",
	"orb",
	"drb",
	"ast",
	"tov",
	"stl",
	"blk",
	"ba",
	"pf",
	"pts",
] as const;

/** Rejoue le play-by-play traduit exactement comme le fait l'UI. */
const replayInUi = () => {
	const plays = buildPlayByPlay(engineResult, descriptor.config);
	const boxScore = makeInitialBoxScore();
	let overtimes = 0;
	const quarters: string[] = [];
	let textPlays = 0;
	const textlessTypes = new Set<string>();

	// L'UI traite un evenement a la fois (elle s'arrete au premier texte) :
	// traiter element par element reproduit exactement ses mutations.
	for (const play of plays) {
		const out = processLiveGameEvents({
			events: [play],
			boxScore,
			overtimes,
			quarters,
			sportState: undefined,
		}) as any;
		overtimes = out.overtimes;
		if (out.text !== undefined) {
			textPlays += 1;
		} else if ((play as any).type !== "stat" && (play as any).type !== "init") {
			textlessTypes.add((play as any).type);
		}
	}

	return { plays, boxScore, textPlays, textlessTypes };
};

test("chaque evenement traduit produit un texte dans le play-by-play", () => {
	const { plays, textPlays, textlessTypes } = replayInUi();

	assert.ok(
		plays.length > 500,
		`flux trop pauvre : ${plays.length} evenements`,
	);
	assert.ok(textPlays > 100, `trop peu de textes : ${textPlays}`);
	assert.deepStrictEqual(
		[...textlessTypes],
		[],
		`types sans texte (lignes vides dans l'UI) : ${[...textlessTypes].join(", ")}`,
	);
});

test("le box score live correspond exactement au box score du moteur 2D", () => {
	const { boxScore } = replayInUi();

	// L'UI affiche les equipes dans l'ordre inverse de celui du moteur.
	for (const engineSide of [0, 1] as const) {
		const uiSide = engineSide === 0 ? 1 : 0;
		const engineTeam = engineResult.boxScore.teams[engineSide];
		const uiTeam = boxScore.teams[uiSide];

		assert.strictEqual(uiTeam.tid, engineTeam.tid);

		for (const key of STAT_KEYS) {
			const expected =
				key === "min"
					? // Le box score du moteur n'a pas de minutes d'equipe : c'est la
						// somme des minutes des joueurs (comme le pont ZenGM).
						engineTeam.players.reduce((acc, p) => acc + p.min, 0)
					: key === "ba"
						? // "ba" (tirs contres subis) est special dans ZenGM : present
							// au box score d'equipe, absent des stats du moteur.
							engineTeam.players.reduce(
								(acc, p) => acc + (blockedAgainst.get(p.pid) ?? 0),
								0,
							)
						: engineTeam[key];
			assert.ok(
				Math.abs(uiTeam[key] - expected) < 1e-6,
				`equipe ${engineTeam.abbrev} : ${key} UI=${uiTeam[key]} moteur=${expected}`,
			);
		}

		// Points par periode : somme = total.
		assert.strictEqual(
			uiTeam.ptsQtrs.reduce((acc: number, v: number) => acc + v, 0),
			uiTeam.pts,
		);
		assert.strictEqual(
			uiTeam.ptsQtrs.length,
			engineResult.scoreByPeriod.length,
		);

		for (const enginePlayer of engineTeam.players) {
			const uiPlayer = uiTeam.players.find(
				(p: any) => p.pid === enginePlayer.pid,
			);
			assert.ok(
				uiPlayer,
				`joueur ${enginePlayer.pid} absent du box score live`,
			);
			for (const key of STAT_KEYS) {
				const expected =
					key === "ba"
						? // "ba" (contres subis) n'existe pas dans le moteur : c'est
							// le nombre de contres dont ce joueur est la cible.
							(blockedAgainst.get(enginePlayer.pid) ?? 0)
						: (enginePlayer as any)[key];
				assert.ok(
					Math.abs(uiPlayer[key] - expected) < 1e-6,
					`joueur ${enginePlayer.pid} : ${key} UI=${uiPlayer[key]} moteur=${expected}`,
				);
			}
			// Le +/- suit le nom natif (`pm`) et non `plusMinus`.
			assert.ok(
				Math.abs(uiPlayer.pm - enginePlayer.plusMinus) < 1e-6,
				`joueur ${enginePlayer.pid} : pm UI=${uiPlayer.pm} moteur=${enginePlayer.plusMinus}`,
			);
		}
	}
});

test("les titulaires sont marques sur le terrain et le +/- s'equilibre", () => {
	const { plays, boxScore } = replayInUi();

	const sumPlusMinus = boxScore.teams
		.flatMap((t: any) => t.players)
		.reduce((acc: number, p: any) => acc + p.pm, 0);
	assert.ok(Math.abs(sumPlusMinus) < 1e-6, `+/- non nul : ${sumPlusMinus}`);

	// `gs` positionne `inGame` (joueur sur le terrain) dans l'UI : il doit y
	// avoir exactement les titulaires des deux equipes.
	const gsEvents = plays.filter(
		(play: any) => play.type === "stat" && play.s === "gs",
	);
	const expectedStarters = engineResult.boxScore.teams.reduce(
		(acc, t) => acc + t.players.filter((p) => p.startedGame).length,
		0,
	);
	assert.strictEqual(gsEvents.length, expectedStarters);
	assert.ok(expectedStarters >= 8, `titulaires moteur : ${expectedStarters}`);

	// Les titulaires du moteur ont bien joue dans le box score live.
	for (const engineTeam of engineResult.boxScore.teams) {
		const uiTeam = boxScore.teams.find((t: any) => t.tid === engineTeam.tid);
		for (const enginePlayer of engineTeam.players) {
			if (!enginePlayer.startedGame) {
				continue;
			}
			const uiPlayer = uiTeam.players.find(
				(p: any) => p.pid === enginePlayer.pid,
			);
			assert.ok(
				uiPlayer.min > 0,
				`titulaire ${enginePlayer.pid} sans minutes dans l'UI`,
			);
		}
	}
});

test("direct segmente avec temps-mort et tactiques : le box score live reste exact", async () => {
	resetG();
	const teams: [any, any] = [makeTeam(0, 0.1), makeTeam(1, 0)];
	const commands: CoachingCommand[] = [
		{ tick: 500, kind: "timeout", team: 0 },
		{
			tick: 500,
			kind: "tactics",
			team: 0,
			tactics: {
				offense: { tempo: 90, shotProfile: { threePointer: 1.5, atRim: 0.8 } },
				defense: { pressure: 85, coverage: { switch: 80, drop: 20, ice: 20 } },
			},
		},
		{ tick: 4000, kind: "timeout", team: 1 },
	];
	const setup = await prepareZengm2dMatch({
		gid: 92,
		day: 5,
		teams,
		homeCourtFactor: 1,
		neutralSite: false,
		coaching: commands,
	});
	const sim = new MatchSimulation(setup.matchOptions);
	const translator = new PlayByPlayTranslator(setup.config);
	const allPlays: any[] = [];
	let baseEventIndex = 0;
	let guard = 0;
	while (!sim.finished && guard++ < 12) {
		sim.runToPeriodEnd();
		const events = sim.log.events;
		let endIndex = events.length;
		if (!sim.finished) {
			for (let i = events.length - 1; i >= 0; i--) {
				if (events[i]?.type === "PERIOD_END") {
					endIndex = i + 1;
					break;
				}
			}
		}
		const partial = sim.resultSoFar();
		const segment = translator.translate(
			events.slice(baseEventIndex, endIndex),
			partial.boxScore,
			{ init: baseEventIndex === 0, reconcile: true },
		);
		allPlays.push(...segment);
		baseEventIndex = endIndex;
	}
	const finalResult = sim.resultSoFar();
	assert.ok(
		finalResult.events.some((e) => e.type === "TIMEOUT"),
		"le temps-mort apparait dans le journal moteur",
	);

	// 1. Traduction segmentee = traduction complete (box score exact).
	const boxScore = makeInitialBoxScore(finalResult);
	let overtimes = 0;
	const quarters: string[] = [];
	for (const play of allPlays) {
		const out = processLiveGameEvents({
			events: [play],
			boxScore,
			overtimes,
			quarters,
			sportState: undefined,
		}) as any;
		overtimes = out.overtimes;
	}
	for (const engineSide of [0, 1] as const) {
		const uiSide = engineSide === 0 ? 1 : 0;
		const engineTeam = finalResult.boxScore.teams[engineSide];
		const uiTeam = boxScore.teams[uiSide];
		for (const key of STAT_KEYS) {
			const expected =
				key === "min"
					? engineTeam.players.reduce((acc, p) => acc + p.min, 0)
					: key === "ba"
						? engineTeam.players.reduce((acc, p) => {
								let blocked = 0;
								for (const event of finalResult.events) {
									if (event.type === "BLOCK" && event.targetId === p.pid) {
										blocked += 1;
									}
								}
								return acc + blocked;
							}, 0)
						: engineTeam[key];
			assert.ok(
				Math.abs(uiTeam[key] - expected) < 1e-6,
				`segment ${key} UI=${uiTeam[key]} moteur=${expected}`,
			);
		}
	}

	// 2. Le descripteur avec timeline de coaching se rejoue a l'identique.
	const results = gameResultsFromMatchResult({
		options: setup.options,
		config: setup.config,
		injuryPerPlayerMinute: setup.injuryPerPlayerMinute,
		homeInput: setup.homeInput,
		awayInput: setup.awayInput,
		tacticsOption: setup.tacticsOption,
		result: finalResult,
		coaching: commands,
	});
	const descriptor = results.zengm2d as Zengm2dReplayDescriptor;
	assert.deepStrictEqual(descriptor.coaching, commands);
	const replayed = simulateFromReplay(descriptor);
	assert.strictEqual(replayed.simHash, finalResult.simHash);
});

test("re-simulation du 1er segment (temps-mort en Q1) : le delta garde init + stats", async () => {
	resetG();
	const teams: [any, any] = [makeTeam(0, 0.1), makeTeam(1, 0)];
	const setup = await prepareZengm2dMatch({
		gid: 94,
		day: 6,
		teams,
		homeCourtFactor: 1,
		neutralSite: false,
	});
	const base = new MatchSimulation(setup.matchOptions);
	const baseSnapshot = base.snapshot();
	// Etat du traducteur d'un segment de 1er quart-temps : vide, comme dans
	// liveStart (le snapshot est pris avant la traduction initiale).
	const translatorBaseState = new PlayByPlayTranslator(setup.config).snapshot();

	const sim = MatchSimulation.restore(setup.matchOptions, baseSnapshot);
	sim.addCoachingCommand({ tick: 300, kind: "timeout", team: 0 });
	sim.runToPeriodEnd();
	const events = sim.log.events;
	let endIndex = events.length;
	for (let i = events.length - 1; i >= 0; i--) {
		if (events[i]?.type === "PERIOD_END") {
			endIndex = i + 1;
			break;
		}
	}
	const partial = sim.resultSoFar();
	const translator = PlayByPlayTranslator.fromSnapshot(
		setup.config,
		translatorBaseState,
	);
	const segPlays = translator.translate(
		events.slice(0, endIndex),
		partial.boxScore,
		{
			init: true,
			reconcile: true,
		},
	);
	// Sans `init`, tous les events `stat` disparaissent (box score live fige).
	assert.ok(
		segPlays.filter((p) => (p as any).type === "stat").length > 0,
		"aucun event stat dans le delta",
	);
	assert.equal((segPlays[0] as any)?.type, "init");

	const boxScore = makeInitialBoxScore(partial as any);
	const quarters: string[] = [];
	for (const play of segPlays) {
		processLiveGameEvents({
			events: [play],
			boxScore,
			overtimes: 0,
			quarters,
			sportState: undefined,
		});
	}
	const engineTeam = partial.boxScore.teams[0];
	const uiTeam = boxScore.teams[1];
	assert.ok(
		Math.abs(uiTeam.pts - engineTeam.pts) < 1e-9,
		`pts ${uiTeam.pts} != ${engineTeam.pts}`,
	);
	assert.ok(
		Math.abs(uiTeam.fga - engineTeam.fga) < 1e-9,
		`fga ${uiTeam.fga} != ${engineTeam.fga}`,
	);
});
