import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTIONS, FEATURE_COUNT } from "../src/features.ts";
import { HeuristicPolicy } from "../src/policy/heuristic.ts";
import type { PolicyView } from "../src/policy/policy.ts";
import { computeMoveIntents } from "../src/policy/movement.ts";
import { Rng } from "../src/rng.ts";
import { NBA_CONFIG } from "../src/sportConfig.ts";

const attrs = {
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
};

const HOOP = { x: 27, y: 7.5 };

/**
 * Porteur seul devant : ses 4 coequipiers et les 5 defenseurs sont derriere
 * lui (plus loin du panier). Le contexte de transition est pose comme le
 * ferait le moteur apres un rebond defensif / une interception.
 */
const makeBreakView = (
	handlerX: number,
	overrides?: Partial<PolicyView>,
): PolicyView => {
	const players = [];
	for (let i = 0; i < 10; i++) {
		const team = (i < 5 ? 0 : 1) as 0 | 1;
		const index = i % 5;
		const isHandler = i === 0;
		players.push({
			pid: i + 1,
			team,
			x: isHandler ? handlerX : 9 + index * 1.2,
			y: isHandler ? 7.5 : 3 + index * 2,
			vx: 0,
			vy: 0,
			attrs,
			fouls: 0,
			stamina: 100,
			onCourt: true,
			assignedManPid: team === 1 ? index + 1 : null,
		});
	}
	const mask = new Array(ACTIONS.length).fill(0);
	for (let slot = 0; slot < 4; slot++) {
		mask[ACTIONS.indexOf(`PASS_TO_${slot}`)] = 1;
	}
	for (const name of [
		"DRIBBLE_TO",
		"SHOOT_THREE",
		"SHOOT_AT_RIM",
		"SHOOT_LOW_POST",
		"SHOOT_MID_RANGE",
	]) {
		mask[ACTIONS.indexOf(name)] = 1;
	}
	const handlerDist = Math.hypot(handlerX - HOOP.x, 0);
	const spots: Record<number, { x: number; y: number }> = {};
	for (let i = 0; i < 5; i++) {
		spots[i + 1] = { x: i === 0 ? handlerX : 22, y: i === 0 ? 7.5 : 3 + i * 2 };
	}
	return {
		tick: 120,
		players,
		ball: { x: handlerX, y: 7.5, z: 1, holderId: 1 },
		ballMode: "held",
		hoop: HOOP,
		ownHoop: { x: 1.5, y: 7.5 },
		possession: 0,
		handlerPid: 1,
		shotClock: 18,
		period: 2,
		clockRemaining: 400,
		scoreDiff: 0,
		possessionElapsed: 1,
		plannedShotAt: 16,
		passCount: 0,
		ballScreen: false,
		ballScreenCoverage: null,
		spotAssignments: spots,
		plannedZone: "threePointer",
		shotQuality: 0.8,
		contest: 0,
		actionMask: mask,
		features: new Array(FEATURE_COUNT).fill(0.1),
		inAttackZoneBonus: 0,
		transition: {
			active: true,
			fastBreak: true,
			numbersAdvantage: 1,
			defendersBehindBall: 5,
			handlerDistanceToHoop: handlerDist,
			nearestDefenderDist: 4,
			handlerAheadOfTeammates: true,
			clearPathToRim: true,
		},
		cfg: NBA_CONFIG,
		rng: new Rng("fastbreak-test"),
		...overrides,
	};
};

test("contre-attaque : porteur seul pres du cercle tire, ne repasse pas en arriere", () => {
	const view = makeBreakView(24.5);
	const decision = new HeuristicPolicy().decide(view)[0]!;
	assert.equal(decision.pid, 1);
	assert.ok(
		!decision.action.startsWith("PASS_TO_"),
		`passe arriere en contre-attaque : ${decision.action}`,
	);
	assert.equal(decision.action, "SHOOT_AT_RIM");
});

test("contre-attaque : porteur au milieu du terrain attaque le cercle par le dribble", () => {
	// Meme avec un coequipier demarque (et une passe ouverte dans le masque),
	// le porteur seul ne doit pas renverser le ballon.
	const view = makeBreakView(19);
	const decision = new HeuristicPolicy().decide(view)[0]!;
	assert.ok(
		decision.action === "DRIBBLE_TO" || decision.action.startsWith("SHOOT"),
		`decision inattendue : ${decision.action}`,
	);
	assert.ok(!decision.action.startsWith("PASS_TO_"));
});

test("contre-attaque : le mouvement du porteur vise le cercle, pas une tache sur l'arc", () => {
	const view = makeBreakView(19);
	const intents = computeMoveIntents(view);
	const handler = intents.find((intent) => intent.pid === 1)!;
	const towardCenter = view.hoop.x < view.cfg.courtLength / 2 ? 1 : -1;
	const attack = {
		x: view.hoop.x + towardCenter * 0.9,
		y: view.hoop.y,
	};
	assert.equal(handler.state, "HANDLER");
	assert.ok(
		Math.hypot(handler.x - attack.x, handler.y - attack.y) < 0.5,
		`cible ${handler.x.toFixed(2)},${handler.y.toFixed(2)} au lieu de ${attack.x},${attack.y}`,
	);
});

test("attaque placee : le porteur reste fidele a sa tache de spacing", () => {
	const view = makeBreakView(19, {
		possessionElapsed: 9,
		transition: undefined,
	});
	// Defense installee goal-side : le couloir vers le panier n'est pas ouvert.
	view.players = view.players.map((p) =>
		p.pid === 6 ? { ...p, x: 22.5, y: 7.5 } : p,
	);
	const intents = computeMoveIntents(view);
	const handler = intents.find((intent) => intent.pid === 1)!;
	assert.ok(
		Math.hypot(
			handler.x - view.spotAssignments[1]!.x,
			handler.y - view.spotAssignments[1]!.y,
		) < 1.2,
	);
});
