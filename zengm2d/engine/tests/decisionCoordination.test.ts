import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTIONS, FEATURE_COUNT } from "../src/features.ts";
import { HeuristicPolicy } from "../src/policy/heuristic.ts";
import type { PolicyView, PolicyPlayerView } from "../src/policy/policy.ts";
import type { EngineAttributes } from "../src/attributes.ts";
import { Rng } from "../src/rng.ts";
import { NBA_CONFIG } from "../src/sportConfig.ts";
import { simulateMatch } from "../src/simulation.ts";
import { syntheticTeams } from "../src/synthetic.ts";

/**
 * Matrice de decision : croise `heuristic.decide()` avec l'etat collectif
 * (PnR couvert, couloir de passe, qualite du defenseur, poste bas, transition,
 * passe tactique). Fixtures synthetiques, deterministes, sans simulation.
 *
 * Les cas DEC-BASE / DROP / ICE / LANE-FB pincent le comportement de reference ;
 * les cas de couplage (LANE place, IQ, LOWPOST, SWITCH, TRANSITION, TACT-PASS)
 * formalisent le contrat de coordination expose par `PolicyView`.
 */

const HOOP = { x: 27, y: 7.5 };
const OWN_HOOP = { x: 1.5, y: 7.5 };
const CONTEST_DISTANCE = 2.3;

const baseAttrs = (over: Partial<EngineAttributes> = {}): EngineAttributes => ({
	height: 2,
	speed: 70,
	jumping: 70,
	endurance: 70,
	insideShooting: 70,
	freeThrow: 75,
	midShooting: 70,
	threeShooting: 70,
	offenseIQ: 70,
	defenseIQ: 70,
	rebounding: 60,
	passing: 70,
	defense: 65,
	blocking: 60,
	stealing: 65,
	fouling: 40,
	...over,
});

type PlayerSpec = PolicyPlayerView;

const pl = (
	pid: number,
	team: 0 | 1,
	x: number,
	y: number,
	attrs: EngineAttributes = baseAttrs(),
): PlayerSpec => ({
	pid,
	team,
	x,
	y,
	vx: 0,
	vy: 0,
	attrs,
	fouls: 0,
	onCourt: true,
	assignedManPid: null,
	stamina: 100,
});

const crippled = (pid: number, x: number, y: number): PlayerSpec =>
	pl(
		pid,
		0,
		x,
		y,
		baseAttrs({ insideShooting: 10, midShooting: 10, threeShooting: 10 }),
	);

const standardMask = (): number[] => {
	const mask = new Array<number>(ACTIONS.length).fill(0);
	for (let slot = 0; slot < 4; slot++) {
		mask[ACTIONS.indexOf(`PASS_TO_${slot}`)] = 1;
	}
	for (const action of [
		"DRIBBLE_TO",
		"SHOOT_THREE",
		"SHOOT_AT_RIM",
		"SHOOT_LOW_POST",
		"SHOOT_MID_RANGE",
	]) {
		mask[ACTIONS.indexOf(action)] = 1;
	}
	return mask;
};

const contestFor = (players: PlayerSpec[], pid: number): number => {
	const p = players.find((q) => q.pid === pid)!;
	let nearest = Infinity;
	let defender: PlayerSpec | null = null;
	for (const d of players) {
		if (!d.onCourt || d.team === p.team) continue;
		const distance = Math.hypot(d.x - p.x, d.y - p.y);
		if (distance < nearest) {
			nearest = distance;
			defender = d;
		}
	}
	const proximity = Math.max(
		0,
		Math.min(1, (CONTEST_DISTANCE - nearest) / 1.8),
	);
	const skill = defender ? (defender.attrs.defenseIQ - 50) / 100 : 0;
	return Math.max(0, Math.min(1, proximity * (1 + skill)));
};

const mk = (
	players: PlayerSpec[],
	over: Partial<PolicyView> = {},
): PolicyView => {
	const handler = players.find((p) => p.pid === 1)!;
	const contest = contestFor(players, 1);
	const spots: Record<number, { x: number; y: number }> = {};
	for (const p of players) {
		if (p.team === 0) {
			spots[p.pid] = { x: p.x, y: p.y };
		}
	}
	return {
		tick: 600,
		players,
		ball: { x: handler.x, y: handler.y, z: 1, holderId: 1 },
		ballMode: "held",
		hoop: HOOP,
		ownHoop: OWN_HOOP,
		possession: 0,
		handlerPid: 1,
		shotClock: 12,
		period: 2,
		clockRemaining: 400,
		scoreDiff: 0,
		possessionElapsed: 12,
		plannedShotAt: 14,
		spotAssignments: spots,
		plannedZone: "midRange",
		shotQuality: 1 - contest,
		ballScreen: false,
		contest,
		actionMask: standardMask(),
		features: new Array(FEATURE_COUNT).fill(0.1),
		passCount: 0,
		ballMovement: 50,
		inAttackZoneBonus: 0,
		cfg: NBA_CONFIG,
		rng: new Rng("decision-coordination"),
		...over,
	};
};

const decide = (view: PolicyView) => new HeuristicPolicy().decide(view)[0];

/* ------------------------------------------------------------------ P0 */

test("DEC-BASE-01 : porteur ouvert a mi-distance tire", () => {
	const players = [
		pl(1, 0, 21.5, 7.5),
		pl(2, 0, 18, 2),
		pl(3, 0, 18, 13),
		pl(4, 0, 24, 12),
		pl(5, 0, 24, 2),
		pl(6, 1, 23.5, 7.5),
		pl(7, 1, 17, 2),
		pl(8, 1, 17, 13),
		pl(9, 1, 23, 12),
		pl(10, 1, 23, 2),
	];
	const view = mk(players, { possessionElapsed: 12, plannedShotAt: 14 });
	assert.ok(Math.abs(view.contest - 0.2) < 1e-9);
	assert.deepEqual(decide(view), {
		pid: 1,
		action: "SHOOT_MID_RANGE",
		shotType: "midRange",
	});
});

const pnrPlayers = (kind: "drop" | "switch" | "ice"): PlayerSpec[] => {
	let handler = pl(1, 0, 20.5, 7.5, baseAttrs({ height: 1.9, speed: 90 }));
	let defenderOnHandler = pl(
		6,
		1,
		22.6,
		7.5,
		baseAttrs({ height: 2.15, speed: 55, defenseIQ: 70 }),
	);
	const defenderOnRoller = pl(
		7,
		1,
		25.4,
		7.5,
		baseAttrs({ height: 1.9, defenseIQ: 70 }),
	);
	const setter = pl(
		2,
		0,
		25.1,
		7.5,
		baseAttrs({ height: 2.13, insideShooting: 40 }),
	);
	if (kind === "drop") {
		defenderOnHandler = pl(
			6,
			1,
			23.3,
			7.5,
			baseAttrs({ height: 1.95, speed: 85, defenseIQ: 70 }),
		);
	}
	if (kind === "ice") {
		handler = pl(1, 0, 19, 2.4, baseAttrs({ height: 1.9, speed: 90 }));
		defenderOnHandler = pl(
			6,
			1,
			20.1,
			3.55,
			baseAttrs({ height: 1.95, defenseIQ: 70 }),
		);
	}
	return [
		handler,
		setter,
		crippled(3, 4, 2),
		crippled(4, 4, 13),
		crippled(5, 3, 7.5),
		defenderOnHandler,
		defenderOnRoller,
		pl(8, 1, 5, 2),
		pl(9, 1, 5, 13),
		pl(10, 1, 4, 7.5),
	];
};

const pnrView = (kind: "drop" | "switch" | "ice"): PolicyView =>
	mk(pnrPlayers(kind), {
		ballScreen: true,
		ballScreenCoverage: kind,
		possessionElapsed: 5.5,
		plannedShotAt: 6.0,
		plannedZone: kind === "ice" ? "threePointer" : "midRange",
	});

test("DEC-PNR-DROP-01 : drop laisse le pull-up a mi-distance", () => {
	const view = pnrView("drop");
	assert.equal(view.contest, 0);
	assert.deepEqual(decide(view), {
		pid: 1,
		action: "SHOOT_MID_RANGE",
		shotType: "midRange",
	});
});

test("DEC-PNR-ICE-01 : ICE nie le milieu, le porteur continue", () => {
	const view = pnrView("ice");
	assert.ok(Math.abs(view.contest - 0.472) < 0.002);
	assert.deepEqual(decide(view), { pid: 1, action: "DRIBBLE_TO" });
});

const lanePlayers = (laneBlocked: boolean): PlayerSpec[] => [
	pl(1, 0, 18, 7.5),
	pl(2, 0, 23.5, 0.85),
	pl(3, 0, 23.5, 14.15),
	crippled(4, 4, 13),
	crippled(5, 3, 7.5),
	pl(6, 1, 18.7, 7.5),
	laneBlocked ? pl(7, 1, 20.75, 4.175) : pl(7, 1, 30, 14),
	pl(8, 1, 30, 1),
	pl(9, 1, 5, 2),
	pl(10, 1, 5, 13),
];

const fastBreak = (): PolicyView["transition"] => ({
	active: true,
	fastBreak: true,
	numbersAdvantage: 2,
	defendersBehindBall: 1,
	handlerDistanceToHoop: 9,
	nearestDefenderDist: 1.2,
	handlerAheadOfTeammates: true,
	clearPathToRim: false,
});

test("DEC-PASS-LANE-FB-01 : en contre-attaque le couloir bouche ecarte la passe", () => {
	const open = mk(lanePlayers(false), {
		plannedZone: "threePointer",
		possessionElapsed: 2,
		transition: fastBreak(),
	});
	const blocked = mk(lanePlayers(true), {
		plannedZone: "threePointer",
		possessionElapsed: 2,
		transition: fastBreak(),
	});
	assert.deepEqual(decide(open), {
		pid: 1,
		action: "PASS_TO_0",
		targetPid: 2,
	});
	assert.deepEqual(decide(blocked), {
		pid: 1,
		action: "PASS_TO_1",
		targetPid: 3,
	});
});

/* ------------------------------------------------------------------ P1 */

test("DEC-PASS-LANE-01 : en attaque placee le couloir bouche pese aussi", () => {
	const open = mk(lanePlayers(false), {
		plannedZone: "threePointer",
		possessionElapsed: 2,
	});
	const blocked = mk(lanePlayers(true), {
		plannedZone: "threePointer",
		possessionElapsed: 2,
	});
	assert.deepEqual(decide(open), {
		pid: 1,
		action: "PASS_TO_0",
		targetPid: 2,
	});
	assert.deepEqual(decide(blocked), {
		pid: 1,
		action: "PASS_TO_1",
		targetPid: 3,
	});
});

const iqPlayers = (iq2: number, iq3: number): PlayerSpec[] => [
	pl(1, 0, 20, 7.5),
	pl(2, 0, 22, 3.2),
	pl(3, 0, 22, 11.8),
	crippled(4, 4, 13),
	crippled(5, 3, 7.5),
	pl(6, 1, 20.8, 7.5, baseAttrs({ defenseIQ: 70 })),
	pl(7, 1, 23.2, 3.2, baseAttrs({ defenseIQ: iq2 })),
	pl(8, 1, 23.2, 11.8, baseAttrs({ defenseIQ: iq3 })),
	pl(9, 1, 5, 2),
	pl(10, 1, 5, 13),
];

test("DEC-PASS-IQ-01 : le passeur preferera l'homme garde par le moins bon defenseur", () => {
	const smartOn2 = mk(iqPlayers(90, 20), {
		plannedZone: "midRange",
		possessionElapsed: 4,
	});
	const smartOn3 = mk(iqPlayers(20, 90), {
		plannedZone: "midRange",
		possessionElapsed: 4,
	});
	assert.deepEqual(decide(smartOn2), {
		pid: 1,
		action: "PASS_TO_1",
		targetPid: 3,
	});
	assert.deepEqual(decide(smartOn3), {
		pid: 1,
		action: "PASS_TO_0",
		targetPid: 2,
	});
});

test("DEC-PASS-LOWPOST-01 : un poste bas adroit est evalue en lowPost, pas en midRange", () => {
	const players = [
		pl(1, 0, 19, 7.5),
		pl(
			2,
			0,
			24.31,
			4.81,
			baseAttrs({ insideShooting: 99, midShooting: 30, threeShooting: 30 }),
		),
		pl(
			3,
			0,
			24.31,
			10.19,
			baseAttrs({ insideShooting: 40, midShooting: 50, threeShooting: 40 }),
		),
		crippled(4, 4, 13),
		crippled(5, 3, 7.5),
		pl(6, 1, 19.8, 7.5, baseAttrs({ defenseIQ: 70 })),
		pl(7, 1, 22.2, 4.2, baseAttrs({ defenseIQ: 70 })),
		pl(8, 1, 22.2, 10.8, baseAttrs({ defenseIQ: 70 })),
		pl(9, 1, 5, 2),
		pl(10, 1, 5, 13),
	];
	const view = mk(players, {
		plannedZone: "lowPost",
		possessionElapsed: 4,
	});
	assert.deepEqual(decide(view), {
		pid: 1,
		action: "PASS_TO_0",
		targetPid: 2,
	});
});

test("DEC-PNR-SWITCH-01 : le mismatch petit-sur-grand envoie la balle au roll", () => {
	const view = pnrView("switch");
	assert.deepEqual(decide(view), {
		pid: 1,
		action: "PASS_TO_0",
		targetPid: 2,
	});
});

const transitionPlayers = (): PlayerSpec[] => [
	pl(1, 0, 24.5, 7.5),
	// Coequipier plus avance que le porteur (autorise a la passe en transition).
	pl(2, 0, 25.5, 8.5, baseAttrs({ insideShooting: 50 })),
	crippled(3, 4, 2),
	crippled(4, 4, 13),
	crippled(5, 3, 7.5),
	pl(6, 1, 25.3, 7.5),
	pl(7, 1, 30, 14),
	pl(8, 1, 30, 1),
	pl(9, 1, 5, 13),
	pl(10, 1, 5, 2),
];

const transitionView = (advantage: number): PolicyView =>
	mk(transitionPlayers(), {
		possessionElapsed: 2,
		plannedShotAt: 14,
		transition: {
			active: true,
			fastBreak: true,
			numbersAdvantage: advantage,
			defendersBehindBall: advantage,
			handlerDistanceToHoop: 2.5,
			nearestDefenderDist: 0.8,
			handlerAheadOfTeammates: advantage >= 2,
			clearPathToRim: advantage >= 2,
		},
	});

test("DEC-TRANS-ADV-01 : sans avantage numerique, on ne force pas le cercle", () => {
	const outnumbered = transitionView(1);
	const advantage = transitionView(3);
	assert.deepEqual(decide(outnumbered), {
		pid: 1,
		action: "PASS_TO_0",
		targetPid: 2,
	});
	assert.deepEqual(decide(advantage), {
		pid: 1,
		action: "SHOOT_AT_RIM",
		shotType: "atRim",
	});
});

test("DEC-TACT-PASS-01 : une passe dessinee n'est forcee que si le porteur est au depart", () => {
	const players = [
		pl(1, 0, 7, 7.5),
		pl(
			2,
			0,
			15,
			2,
			baseAttrs({ insideShooting: 10, midShooting: 10, threeShooting: 10 }),
		),
		crippled(3, 5, 13),
		crippled(4, 4, 7.5),
		crippled(5, 5, 2),
		pl(6, 1, 7.7, 7.5),
		pl(7, 1, 15.5, 2),
		pl(8, 1, 4, 7.5),
		pl(9, 1, 5, 13),
		pl(10, 1, 5, 2),
	];
	const tactic: NonNullable<PolicyView["tactic"]> = {
		runs: [],
		dribbles: [],
		screens: [],
		zones: [],
		passes: [{ team: 0, from: { x: 15, y: 2 }, to: { x: 25, y: 1 } }],
		instructions: [],
		stats: {
			runs: 0,
			dribbles: 0,
			screens: 0,
			zones: 0,
			passes: 1,
			instructions: 0,
		},
	};
	const base = mk(players, {
		plannedZone: "midRange",
		possessionElapsed: 3,
	});
	assert.deepEqual(decide(base), { pid: 1, action: "DRIBBLE_TO" });
	assert.deepEqual(decide({ ...base, tactic }), {
		pid: 1,
		action: "DRIBBLE_TO",
	});

	// Controle positif : le porteur au depart du trace declenche la passe.
	const near = mk(
		players.map((p) => (p.pid === 1 ? { ...p, x: 15.2, y: 1.8 } : p)),
		{ plannedZone: "midRange", possessionElapsed: 3, tactic },
	);
	assert.deepEqual(decide(near), {
		pid: 1,
		action: "PASS_TO_0",
		targetPid: 2,
	});
});

test("COORD-VIEW-01 : le moteur expose l'etat de coordination dans PolicyView", () => {
	const inner = new HeuristicPolicy();
	let views = 0;
	let withScreen = 0;
	let withSetter = 0;
	const spy = {
		id: "spy-heuristic",
		version: "1.0.0",
		kind: "heuristic" as const,
		move: (view: PolicyView) => inner.move(view),
		decide: (view: PolicyView) => {
			views++;
			if (view.coordination && view.coordination.screenPhase !== null) {
				withScreen++;
			}
			if (view.coordination && view.coordination.screenSetterPid !== null) {
				withSetter++;
			}
			return inner.decide(view);
		},
	};
	const { home, away } = syntheticTeams(7, 60);
	simulateMatch({
		seed: "zengm2d:coord-view",
		home,
		away,
		recordTrajectory: "none",
		policy: spy,
	});
	assert.ok(views > 0, "aucune decision observee");
	assert.ok(withScreen > 0, "aucun ecran planifie expose dans coordination");
	assert.ok(withSetter > 0, "aucun poseur expose dans coordination");
});
