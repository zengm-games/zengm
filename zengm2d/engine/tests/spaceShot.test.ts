import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTIONS, FEATURE_COUNT } from "../src/features.ts";
import { HeuristicPolicy } from "../src/policy/heuristic.ts";
import { computeMoveIntents } from "../src/policy/movement.ts";
import { computeOpenSpace } from "../src/policy/space.ts";
import type { PolicyView, PolicyPlayerView } from "../src/policy/policy.ts";
import type { EngineAttributes } from "../src/attributes.ts";
import { Rng } from "../src/rng.ts";
import { NBA_CONFIG } from "../src/sportConfig.ts";
import {
	MatchSimulation,
	simulateMatch,
	missContactPoint,
} from "../src/simulation.ts";
import { syntheticTeams } from "../src/synthetic.ts";
import { solveBallisticVelocity, shotFlightTime } from "../src/physics.ts";
import { BACKBOARD_OFFSET, BALL_RADIUS, RIM_RADIUS } from "../src/court.ts";

const HOOP = { x: 27, y: 7.5 };
const OWN_HOOP = { x: 1.5, y: 7.5 };

const attrs = (over: Partial<EngineAttributes> = {}): EngineAttributes => ({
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
	ballHandling: 70,
	defense: 65,
	blocking: 60,
	stealing: 65,
	fouling: 40,
	...over,
});

const pl = (
	pid: number,
	team: 0 | 1,
	x: number,
	y: number,
	a: EngineAttributes = attrs(),
): PolicyPlayerView => ({
	pid,
	team,
	x,
	y,
	vx: 0,
	vy: 0,
	attrs: a,
	fouls: 0,
	onCourt: true,
	assignedManPid: null,
	stamina: 100,
});

const mask = (): number[] => {
	const m = new Array<number>(ACTIONS.length).fill(0);
	for (let slot = 0; slot < 4; slot++)
		m[ACTIONS.indexOf(`PASS_TO_${slot}`)] = 1;
	for (const name of [
		"DRIBBLE_TO",
		"SHOOT_THREE",
		"SHOOT_AT_RIM",
		"SHOOT_LOW_POST",
		"SHOOT_MID_RANGE",
	]) {
		m[ACTIONS.indexOf(name)] = 1;
	}
	return m;
};

const mk = (
	players: PolicyPlayerView[],
	over: Partial<PolicyView> = {},
): PolicyView => {
	const handler = players.find((p) => p.pid === 1)!;
	const spots: Record<number, { x: number; y: number }> = {};
	for (const p of players) {
		if (p.team === 0) spots[p.pid] = { x: p.x, y: p.y };
	}
	return {
		tick: 600,
		players,
		ball: { x: handler.x, y: handler.y, z: 0, holderId: 1 },
		ballMode: "held",
		hoop: HOOP,
		ownHoop: OWN_HOOP,
		possession: 0,
		handlerPid: 1,
		shotClock: 14,
		period: 2,
		clockRemaining: 400,
		scoreDiff: 0,
		possessionElapsed: 2,
		plannedShotAt: 14,
		spotAssignments: spots,
		plannedZone: "threePointer",
		shotQuality: 0.5,
		contest: 0.8,
		ballScreen: false,
		actionMask: mask(),
		features: new Array(FEATURE_COUNT).fill(0.1),
		passCount: 0,
		ballMovement: 50,
		inAttackZoneBonus: 0,
		cfg: NBA_CONFIG,
		rng: new Rng("space-shot-test"),
		...over,
	};
};

const helpFar = (): PolicyPlayerView[] => [
	pl(7, 1, 11.5, 7.5),
	pl(8, 1, 11, 1.5),
	pl(9, 1, 11, 13.5),
	pl(10, 1, 13, 5),
];

test("SPACE-01 : couloir ouvert = boulevard, defenseur dans le couloir = non", () => {
	const open = [
		pl(1, 0, 19, 7.5),
		pl(2, 0, 22, 3),
		pl(3, 0, 22, 12),
		pl(4, 0, 20, 13),
		pl(5, 0, 20, 2),
		...helpFar(),
	];
	const spaceOpen = computeOpenSpace(open, 1, HOOP);
	assert.ok(spaceOpen.rimLaneOpen > 0.7, `open=${spaceOpen.rimLaneOpen}`);
	assert.equal(spaceOpen.boulevard, true);

	const blocked = open.map((p) => (p.pid === 7 ? { ...p, x: 23, y: 7.5 } : p));
	const spaceBlocked = computeOpenSpace(blocked, 1, HOOP);
	assert.ok(
		spaceBlocked.rimLaneOpen < 0.2,
		`blocked=${spaceBlocked.rimLaneOpen}`,
	);
	assert.equal(spaceBlocked.boulevard, false);
});

test("SPACE-02 : isolement 1v1 et avantage de dribble", () => {
	const players = [
		pl(1, 0, 18, 7.5, attrs({ ballHandling: 90 })),
		pl(2, 0, 22, 2),
		pl(3, 0, 22, 13),
		pl(4, 0, 20, 14),
		pl(5, 0, 20, 1),
		pl(6, 1, 19.2, 7.5, attrs({ defense: 40 })),
		...helpFar(),
	];
	const space = computeOpenSpace(players, 1, HOOP);
	assert.equal(space.isolation, true);
	assert.equal(space.isolationAdvantage, 50);
	assert.ok(space.nearestDefenderDist < 1.5);
});

test("DEC-DRIVE-01 : boulevard ouvert -> le porteur prend le couloir au dribble", () => {
	const players = [
		pl(1, 0, 19, 7.5, attrs({ ballHandling: 85 })),
		pl(2, 0, 22, 2),
		pl(3, 0, 22, 13),
		pl(4, 0, 20, 14),
		pl(5, 0, 20, 1),
		...helpFar(),
	];
	const view = mk(players, { contest: 0.1, shotQuality: 0.9 });
	const space = computeOpenSpace(players, 1, HOOP);
	assert.equal(space.boulevard, true);
	const decision = new HeuristicPolicy().decide(view)[0]!;
	assert.equal(decision.action, "DRIBBLE_TO");
	// Le mouvement vise le cercle, pas la tache de spacing.
	const intent = computeMoveIntents(view).find((i) => i.pid === 1)!;
	assert.ok(
		Math.hypot(intent.x - 26.1, intent.y - 7.5) < 0.5,
		`cible ${intent.x.toFixed(2)},${intent.y.toFixed(2)}`,
	);
});

test("MOV-ISO-01 : un fort dribbleur elimine son defenseur vers le cote oppose", () => {
	const players = [
		pl(1, 0, 18, 7.5, attrs({ ballHandling: 92, speed: 85 })),
		pl(2, 0, 22, 2),
		pl(3, 0, 22, 13),
		pl(4, 0, 20, 14),
		pl(5, 0, 20, 1),
		pl(6, 1, 19.2, 7.5, attrs({ defense: 38 })),
		...helpFar(),
	];
	const view = mk(players, { plannedZone: "midRange", possessionElapsed: 4 });
	const space = computeOpenSpace(players, 1, HOOP);
	assert.equal(space.isolation, true);
	assert.equal(space.boulevard, false);
	const decision = new HeuristicPolicy().decide(view)[0]!;
	assert.equal(decision.action, "DRIBBLE_TO");
	const intent = computeMoveIntents(view).find((i) => i.pid === 1)!;
	assert.ok(
		Math.abs(intent.y - 7.5) >= 0.6,
		`aucun contournement lateral : y=${intent.y.toFixed(2)}`,
	);
});

test("DEC-TRANS-NOBACK-01 : en transition active, pas de passe en arriere", () => {
	const behind = pl(2, 0, 15, 7.5, attrs({ threeShooting: 95 }));
	const players = [
		pl(1, 0, 19, 7.5, attrs({ ballHandling: 50 })),
		behind,
		pl(
			3,
			0,
			20,
			13,
			attrs({ insideShooting: 10, midShooting: 10, threeShooting: 10 }),
		),
		pl(
			4,
			0,
			20,
			2,
			attrs({ insideShooting: 10, midShooting: 10, threeShooting: 10 }),
		),
		pl(
			5,
			0,
			18,
			14,
			attrs({ insideShooting: 10, midShooting: 10, threeShooting: 10 }),
		),
		pl(6, 1, 19.9, 7.5, attrs({ defense: 70 })),
		...helpFar(),
	];
	const view = mk(players, {
		plannedZone: "threePointer",
		possessionElapsed: 2,
		plannedShotAt: 14,
		transition: {
			active: true,
			fastBreak: false,
			numbersAdvantage: 0,
			defendersBehindBall: 0,
			handlerDistanceToHoop: 8,
			nearestDefenderDist: 0.9,
			handlerAheadOfTeammates: false,
			clearPathToRim: false,
		},
	});
	const decision = new HeuristicPolicy().decide(view)[0]!;
	assert.ok(
		decision.action !== "PASS_TO_0" || decision.targetPid !== 2,
		`passe arriere choisie : ${JSON.stringify(decision)}`,
	);
});

test("SHOT-CONTACT-01 : un tir manque touche le cerceau ou la planche", () => {
	const rng = new Rng("shot-contact");
	let rim = 0;
	let board = 0;
	for (let i = 0; i < 120; i++) {
		const contact = missContactPoint(HOOP, { x: 19, y: 7.5 }, NBA_CONFIG, rng);
		if (contact.kind === "rim") {
			rim++;
			const radius = Math.hypot(contact.x - HOOP.x, contact.y - HOOP.y);
			assert.ok(
				Math.abs(radius - (RIM_RADIUS + BALL_RADIUS * 0.65)) < 0.02,
				`bord du cerceau a ${radius.toFixed(3)} m`,
			);
		} else {
			board++;
			assert.ok(
				Math.abs(contact.x - (HOOP.x + BACKBOARD_OFFSET)) < 0.02,
				`planche x=${contact.x.toFixed(3)}`,
			);
		}
	}
	assert.ok(rim > 0 && board > 0, `rim=${rim} board=${board}`);
});

test("SHOT-ARC-01 : l'arc du tir atterrit a z=0 sur le cerceau peint", () => {
	const ft = shotFlightTime(8);
	const from = { x: 19, y: 7.5, z: 0.32 };
	const to = { x: HOOP.x, y: HOOP.y, z: 0 };
	const v = solveBallisticVelocity(from, to, ft);
	let z = from.z;
	let vz = v.vz;
	let maxZ = z;
	const dt = 1 / 60;
	for (let i = 0; i < Math.round(ft * 60); i++) {
		z += vz * dt;
		vz -= 9.81 * dt;
		maxZ = Math.max(maxZ, z);
	}
	assert.ok(Math.abs(z - to.z) < 0.14, `z d'arrivee ${z.toFixed(3)}`);
	assert.ok(maxZ > 0.6, `arc trop plat ${maxZ.toFixed(2)}`);
});

test("SPACE-VIEW-01 : le moteur expose space dans PolicyView", () => {
	const inner = new HeuristicPolicy();
	let seen = 0;
	const spy = {
		id: "spy-space",
		version: "1.0.0",
		kind: "heuristic" as const,
		move: (v: PolicyView) => inner.move(v),
		decide: (v: PolicyView) => {
			if (v.space && Number.isFinite(v.space.rimLaneOpen)) seen++;
			return inner.decide(v);
		},
	};
	const { home, away } = syntheticTeams(7, 60);
	simulateMatch({
		seed: "zengm2d:space-view",
		home,
		away,
		recordTrajectory: "none",
		policy: spy,
	});
	assert.ok(seen > 0);
});

test("BALL-TRAJ-01 : le tir part a RELEASE_Z et l'arc arrive au cerceau sans saut", () => {
	const { home, away } = syntheticTeams(7, 60);
	const sim = new MatchSimulation({
		seed: "zengm2d:shot-trajectory",
		home,
		away,
		recordTrajectory: "full",
	});
	sim.run();
	const byPid = new Map<
		number,
		{
			first: number;
			last: number;
			zFirst: number;
			zLast: number;
			type: string;
		}[]
	>();
	for (const frame of sim.trajectory) {
		for (const p of frame.players) {
			if (p.action !== "SHOOT") continue;
			const runs = byPid.get(p.pid) ?? [];
			const current = runs.at(-1);
			if (current && frame.tick - current.last <= 1) {
				current.last = frame.tick;
				current.zLast = frame.ball.z;
			} else {
				runs.push({
					first: frame.tick,
					last: frame.tick,
					zFirst: frame.ball.z,
					zLast: frame.ball.z,
					type: p.shotType ?? "?",
				});
			}
			byPid.set(p.pid, runs);
		}
	}
	let runs = 0;
	for (const list of byPid.values()) {
		for (const run of list) {
			runs++;
			assert.ok(
				run.zFirst > 0.2 && run.zFirst < 0.5,
				`lacher a z=${run.zFirst} (attendu ~0,32)`,
			);
			assert.ok(
				run.zLast < 0.35,
				`arrivee a z=${run.zLast} (saut de ballon au cerceau)`,
			);
			assert.notEqual(run.type, "?", "shotType manquant dans la telemetrie");
		}
	}
	assert.ok(runs > 50, `tirs observes : ${runs}`);
});

test("FT-ARC-01 : le lancer franc decrit un arc de la main au cerceau", () => {
	const { home, away } = syntheticTeams(7, 60);
	const sim = new MatchSimulation({
		seed: "zengm2d:ft-trajectory",
		home,
		away,
		recordTrajectory: "full",
	});
	sim.run();
	const freeThrows = sim.log.events.filter((e) => e.type === "FREE_THROW");
	assert.ok(freeThrows.length > 0, "aucun lancer franc simule");
	let checked = 0;
	for (const ft of freeThrows.slice(0, 12)) {
		const frames = sim.trajectory.filter(
			(f) => f.tick >= ft.tick - 24 && f.tick <= ft.tick + 1,
		);
		if (frames.length < 20) continue;
		const action = frames[0]!.players.find((p) => p.pid === ft.playerId);
		assert.equal(action?.action, "FREE_THROW");
		const before = frames.filter((f) => f.tick < ft.tick);
		const zs = before.map((f) => f.ball.z);
		assert.ok(
			Math.max(...zs) > 1.2,
			`le ballon ne part pas de la main (max ${Math.max(...zs)})`,
		);
		// Juste avant le lancer, le ballon est au cerceau (pas de saut depuis 1,2 m).
		assert.ok(
			Math.min(...zs.slice(-6)) < 0.25,
			`ballon loin du cerceau avant le lancer : ${Math.min(...zs)}`,
		);
		// Le geste progresse jusqu'au lacher.
		const progress = before
			.map(
				(f) =>
					f.players.find((p) => p.pid === ft.playerId)?.actionProgress ?? 0,
			)
			.reduce((a, b) => Math.max(a, b), 0);
		assert.ok(progress > 0.9, `progression du geste : ${progress}`);
		checked++;
	}
	assert.ok(checked > 0, "aucun lancer franc verifie");
});
