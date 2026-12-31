import { test } from "node:test";
import assert from "node:assert/strict";
import { computeMoveIntents } from "../src/policy/movement.ts";
import { steerPlayer } from "../src/physics.ts";
import type { PolicyView } from "../src/policy/policy.ts";
import type { SimPlayer } from "../src/types.ts";
import type { Rng } from "../src/rng.ts";
import { emptyAttributes, type EngineAttributes } from "../src/attributes.ts";
import { ACTIONS, FEATURE_COUNT } from "../src/features.ts";
import { NBA_CONFIG } from "../src/sportConfig.ts";

/**
 * Matrice mouvement / physique (complements de `movement.test.ts`) :
 * - tracking dynamique du drop PnR (pas de point fige),
 * - selection multicritere du poseur d'ecran,
 * - aide defensive contextuelle (menace reelle du porteur),
 * - courses dessinees interrompues / adaptees,
 * - metriques physiques du jitter au repos.
 */

const HOOP = { x: 27, y: 7.5 };
const OWN_HOOP = { x: 1.5, y: 7.5 };
const OFFENSE_X = [21.5, 21, 21, 24.5, 24.5];
const OFFENSE_Y = [7.5, 3, 12, 1.8, 13.4];

const baseAttrs = (over: Partial<EngineAttributes> = {}): EngineAttributes => ({
	...emptyAttributes(),
	speed: 70,
	offenseIQ: 70,
	defenseIQ: 70,
	height: 2,
	jumping: 70,
	endurance: 70,
	insideShooting: 70,
	freeThrow: 70,
	midShooting: 70,
	threeShooting: 70,
	rebounding: 60,
	passing: 70,
	defense: 65,
	blocking: 60,
	stealing: 65,
	fouling: 40,
	...over,
});

const makeView = (overrides: Partial<PolicyView> = {}): PolicyView => {
	const attrs = baseAttrs();
	const players = [];
	for (let i = 0; i < 10; i++) {
		const team = (i < 5 ? 0 : 1) as 0 | 1;
		const index = i % 5;
		players.push({
			pid: i + 1,
			team,
			x: team === 0 ? OFFENSE_X[index] : OFFENSE_X[index] - 1.6,
			y: team === 0 ? OFFENSE_Y[index] : OFFENSE_Y[index] - 0.4,
			vx: 0,
			vy: 0,
			attrs,
			fouls: 0,
			onCourt: true,
			assignedManPid: team === 1 ? index + 1 : null,
			stamina: 100,
		});
	}
	const spots: Record<number, { x: number; y: number }> = {};
	for (let i = 0; i < 5; i++) {
		spots[i + 1] = { x: OFFENSE_X[i], y: OFFENSE_Y[i] };
	}
	return {
		tick: 600,
		players,
		ball: { x: OFFENSE_X[0], y: OFFENSE_Y[0], z: 1, holderId: 1 },
		ballMode: "held",
		hoop: HOOP,
		ownHoop: OWN_HOOP,
		possession: 0,
		handlerPid: 1,
		shotClock: 18,
		period: 2,
		clockRemaining: 400,
		scoreDiff: 3,
		possessionElapsed: 0,
		plannedShotAt: 14,
		spotAssignments: spots,
		plannedZone: "threePointer",
		shotQuality: 0.6,
		ballScreen: false,
		contest: 0.4,
		actionMask: new Array(ACTIONS.length).fill(0),
		features: new Array(FEATURE_COUNT).fill(0.1),
		passCount: 0,
		inAttackZoneBonus: 0,
		cfg: NBA_CONFIG,
		rng: new Proxy({} as Rng, {
			get() {
				throw new Error("le mouvement ne doit pas consommer le RNG");
			},
		}),
		...overrides,
	};
};

const byPid = (intents: ReturnType<typeof computeMoveIntents>) =>
	new Map(intents.map((intent) => [intent.pid, intent]));

const dist = (
	a: { x: number; y: number },
	b: { x: number; y: number },
): number => Math.hypot(a.x - b.x, a.y - b.y);

const makeBallScreenView = (
	elapsed: number,
	overrides: Partial<PolicyView> = {},
): PolicyView => {
	const base = makeView();
	const attrs = base.players[0].attrs;
	const players = base.players.map((p) => {
		if (p.pid === 1) return { ...p, x: 17, y: 7.5 };
		if (p.pid === 2) {
			return { ...p, x: 19, y: 9, attrs: { ...attrs, height: 2.13 } };
		}
		if (p.pid === 6) return { ...p, x: 17.9, y: 7.2 };
		return p;
	});
	return {
		...base,
		players,
		ball: { x: 17, y: 7.5, z: 1, holderId: 1 },
		ballScreen: true,
		possessionElapsed: elapsed,
		spotAssignments: { ...base.spotAssignments, 1: { x: 17, y: 7.5 } },
		...overrides,
	};
};

test("MOV-PNR-DROP-01 : la cible drop suit la progression du porteur, pas un point fige", () => {
	const base = makeBallScreenView(3.6);
	const moved = makeBallScreenView(3.6, {
		players: makeBallScreenView(3.6).players.map((p) =>
			p.pid === 1 ? { ...p, x: 19, y: 7.5 } : p,
		),
		ball: { x: 19, y: 7.5, z: 1, holderId: 1 },
	});
	const baseDrop = byPid(computeMoveIntents(base)).get(6)!;
	const movedDrop = byPid(computeMoveIntents(moved)).get(6)!;
	assert.equal(baseDrop.state, "DROP");
	assert.equal(movedDrop.state, "DROP");
	assert.ok(
		dist(baseDrop, movedDrop) >= 0.5,
		`le drop n'a suivi que de ${dist(baseDrop, movedDrop).toFixed(2)} m pour 2 m de progression du porteur`,
	);
});

test("MOV-SCREEN-SEL-01 : le poseur est choisi par un score multicritere, pas la taille seule", () => {
	const view = makeBallScreenView(3.6);
	view.players = view.players.map((p) => {
		if (p.pid === 2) {
			return {
				...p,
				x: 24,
				y: 13.5,
				attrs: baseAttrs({ height: 2.13, speed: 30, offenseIQ: 40 }),
			};
		}
		if (p.pid === 3) {
			return {
				...p,
				x: 17.8,
				y: 9,
				attrs: baseAttrs({ height: 2.05, speed: 85, offenseIQ: 80 }),
			};
		}
		return p;
	});
	const intents = byPid(computeMoveIntents(view));
	assert.equal(
		intents.get(3)!.state,
		"SCREEN",
		`poseur choisi : ${
			[...intents.values()]
				.filter((i) => i.state === "SCREEN")
				.map((i) => i.pid)
				.join(",") || "aucun"
		}`,
	);
	assert.notEqual(intents.get(2)!.state, "SCREEN");
});

test("MOV-HELP-01 : l'aide defensive s'intensifie quand le porteur menace le cercle", () => {
	const far = makeView();
	far.players = far.players.map((p) =>
		p.pid === 1 ? { ...p, x: 19.5, y: 7.5 } : p,
	);
	far.ball = { x: 19.5, y: 7.5, z: 1, holderId: 1 };

	const near = makeView();
	near.players = near.players.map((p) =>
		p.pid === 1 ? { ...p, x: 24, y: 7.5 } : p,
	);
	near.ball = { x: 24, y: 7.5, z: 1, holderId: 1 };

	const farHelp = byPid(computeMoveIntents(far)).get(8)!;
	const nearHelp = byPid(computeMoveIntents(near)).get(8)!;
	assert.equal(farHelp.state, "HELP");
	assert.equal(nearHelp.state, "HELP");
	const farSag = dist(farHelp, far.spotAssignments[3] ?? { x: 21, y: 12 });
	const nearSag = dist(nearHelp, near.spotAssignments[3] ?? { x: 21, y: 12 });
	void farSag;
	// Le point d'aide se rapproche du cercle quand la menace augmente.
	assert.ok(
		dist(nearHelp, HOOP) < dist(farHelp, HOOP) - 0.3,
		`aide inchangee : ${dist(farHelp, HOOP).toFixed(2)} -> ${dist(nearHelp, HOOP).toFixed(2)}`,
	);
});

const runTactic = (): NonNullable<PolicyView["tactic"]> => ({
	runs: [
		{
			pid: "2",
			team: 0,
			points: [
				{ x: 21, y: 3 },
				{ x: 24, y: 5 },
			],
		},
	],
	dribbles: [],
	screens: [],
	zones: [],
	passes: [],
	instructions: [],
	stats: {
		runs: 1,
		dribbles: 0,
		screens: 0,
		zones: 0,
		passes: 0,
		instructions: 0,
	},
});

test("MOV-RUN-STOP-01 : une course dessinee s'arrete au changement de possession", () => {
	const base = makeView({ tactic: runTactic(), possessionElapsed: 1.0 });
	const before = byPid(computeMoveIntents(base)).get(2)!;
	assert.equal(before.state, "CUT");
	const after = byPid(
		computeMoveIntents({
			...base,
			possession: 1,
			hoop: OWN_HOOP,
			ownHoop: HOOP,
		}),
	).get(2)!;
	assert.notEqual(
		after.state,
		"CUT",
		"la course continue apres perte de balle",
	);
});

test("MOV-RUN-ADAPT-01 : un defenseur sur le trace fait devier la course dessinee", () => {
	const blocked = makeView({ tactic: runTactic(), possessionElapsed: 6.0 });
	// Point du trace vers t=6/14 : (22.3, 3.86). Defenseur dans le couloir.
	blocked.players = blocked.players.map((p) =>
		p.pid === 9 ? { ...p, x: 22.3, y: 3.9 } : p,
	);
	const free = makeView({ tactic: runTactic(), possessionElapsed: 6.0 });
	const freeTarget = byPid(computeMoveIntents(free)).get(2)!;
	const blockedTarget = byPid(computeMoveIntents(blocked)).get(2)!;
	assert.equal(blockedTarget.state, "CUT");
	assert.ok(
		dist(freeTarget, blockedTarget) >= 0.4,
		`aucune adaptation : cible ${blockedTarget.x.toFixed(2)},${blockedTarget.y.toFixed(2)} identique au trace`,
	);
});

test("PHY-JITTER-01 : le jeu de pieds au repos reste un ajustement physique", () => {
	const base = makeView();
	base.players = base.players.map((p) =>
		p.pid === 1 ? { ...p, x: 18.4, y: 7.6 } : p,
	);
	base.ball = { x: 18.4, y: 7.6, z: 1, holderId: 1 };
	const source = base.players.find((p) => p.pid === 5)!;
	const sim = {
		...source,
		targetX: source.x,
		targetY: source.y,
		state: "SPOT",
		staminaNow: 100,
	} as SimPlayer & {
		targetX: number;
		targetY: number;
		state: string;
		staminaNow: number;
	};

	const dt = 1 / 60;
	const speeds: number[] = [];
	const accels: number[] = [];
	let path = 0;
	let prevX = sim.x;
	let prevY = sim.y;
	let prevVx = 0;
	let prevVy = 0;
	const N = 60 * 30;
	for (let tick = 0; tick < N; tick++) {
		if (tick % 6 === 0) {
			const view = makeView({
				tick: 600 + tick,
				possessionElapsed: tick / 60,
				players: base.players.map((p) =>
					p.pid === 5
						? { ...p, x: sim.x, y: sim.y, vx: sim.vx, vy: sim.vy }
						: p,
				),
				ball: base.ball,
			});
			const intent = computeMoveIntents(view).find((i) => i.pid === 5)!;
			sim.targetX = intent.x;
			sim.targetY = intent.y;
			sim.state = intent.state;
		}
		steerPlayer(sim, dt, NBA_CONFIG);
		speeds.push(Math.hypot(sim.vx, sim.vy));
		accels.push(Math.hypot(sim.vx - prevVx, sim.vy - prevVy) / dt);
		path += Math.hypot(sim.x - prevX, sim.y - prevY);
		prevX = sim.x;
		prevY = sim.y;
		prevVx = sim.vx;
		prevVy = sim.vy;
	}
	const q = (values: number[], p: number): number => {
		const sorted = [...values].sort((a, b) => a - b);
		return sorted[Math.floor(p * (sorted.length - 1))]!;
	};
	const perMinute = (path / 30) * 60;
	const accelP95 = q(accels, 0.95);
	assert.equal(sim.state, "SPOT");
	assert.ok(
		perMinute <= 8,
		`distance au repos ${perMinute.toFixed(1)} m/min > 8`,
	);
	assert.ok(
		accelP95 <= 2,
		`acceleration p95 au repos ${accelP95.toFixed(2)} m/s2 > 2`,
	);
});
