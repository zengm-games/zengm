import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTIONS, FEATURE_COUNT } from "../src/features.ts";
import { NeuralPolicy } from "../src/policy/neural.ts";
import { HeuristicPolicy } from "../src/policy/heuristic.ts";
import type { PolicyView } from "../src/policy/policy.ts";
import { passTargets } from "../src/policy/policy.ts";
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

const makeView = (overrides?: Partial<PolicyView>): PolicyView => {
	const players = [];
	for (let i = 0; i < 10; i++) {
		const team = (i < 5 ? 0 : 1) as 0 | 1;
		players.push({
			pid: i + 1,
			team,
			x: team === 0 ? 20 + i * 0.5 : 22 + i * 0.5,
			y: 4 + (i % 5),
			vx: 0,
			vy: 0,
			attrs,
			fouls: 0,
			stamina: 100,
			onCourt: true,
			assignedManPid: team === 1 ? (i % 5) + 1 : null,
		});
	}
	const mask = new Array(ACTIONS.length).fill(0);
	// Schema v3 : un slot de passe par coequipier (4 max en 5v5).
	for (let slot = 0; slot < 4; slot++) {
		mask[ACTIONS.indexOf(`PASS_TO_${slot}`)] = 1;
	}
	mask[ACTIONS.indexOf("DRIBBLE_TO")] = 1;
	mask[ACTIONS.indexOf("SHOOT_THREE")] = 1;
	mask[ACTIONS.indexOf("SHOOT_AT_RIM")] = 1;
	return {
		tick: 100,
		players,
		ball: { x: 20, y: 4, z: 1, holderId: 1 },
		ballMode: "held",
		hoop: { x: 27, y: 7.5 },
		ownHoop: { x: 1.5, y: 7.5 },
		possession: 0,
		handlerPid: 1,
		shotClock: 12,
		period: 2,
		clockRemaining: 400,
		scoreDiff: 3,
		// Possession mur : le garde-fou de rythme (J6) laisse sinon la main a
		// l'heuristique, ce qui masquerait la decision du modele dans ce test.
		possessionElapsed: 12,
		plannedShotAt: 14,
		spotAssignments: { 1: { x: 24, y: 5 } },
		plannedZone: "threePointer",
		shotQuality: 0.6,
		ballScreen: false,
		contest: 0.4,
		actionMask: mask,
		features: new Array(FEATURE_COUNT).fill(0.1),
		cfg: NBA_CONFIG,
		rng: new Rng("policy-test"),
		...overrides,
	};
};

test("politique heuristique : action valide et deterministe", () => {
	const policy = new HeuristicPolicy();
	const a = policy.decide(makeView());
	const b = policy.decide(makeView());
	assert.equal(a.length, 1);
	assert.ok(ACTIONS.includes(a[0].action), `action inconnue ${a[0].action}`);
	assert.deepEqual(a[0], b[0], "decision non deterministe");
	assert.ok(policy.move(makeView()).length >= 5);
});

test("politique heuristique : respecte le masque", () => {
	const mask = new Array(ACTIONS.length).fill(0);
	mask[ACTIONS.indexOf("DRIBBLE_TO")] = 1;
	const policy = new HeuristicPolicy();
	for (let i = 0; i < 20; i++) {
		const decision = policy.decide(
			makeView({ actionMask: mask, rng: new Rng(`mask-${i}`) }),
		);
		assert.ok(
			decision[0].action === "DRIBBLE_TO" || decision[0].action === "HOLD",
			`action ${decision[0].action} hors masque`,
		);
	}
});

test("politique neuronale : modele absent => repli heuristique", () => {
	const policy = new NeuralPolicy({ net: null });
	const view = makeView();
	const decision = policy.decide(view);
	assert.equal(policy.inferenceErrors, 1);
	assert.ok(ACTIONS.includes(decision[0].action));
});

test("politique neuronale : sortie de modele invalide => repli", () => {
	const policy = new NeuralPolicy({ forward: () => [1, 2, 3] });
	const decision = policy.decide(makeView());
	assert.equal(policy.inferenceErrors, 1);
	assert.ok(ACTIONS.includes(decision[0].action));
});

test("politique neuronale : respecte le masque et choisit le maximum", () => {
	const output = new Array(ACTIONS.length).fill(0);
	output[ACTIONS.indexOf("SHOOT_THREE")] = 0.9;
	output[ACTIONS.indexOf("SHOOT_AT_RIM")] = 0.99;
	const policy = new NeuralPolicy({ forward: () => output });
	const decision = policy.decide(makeView());
	assert.equal(decision[0].action, "SHOOT_AT_RIM");
	assert.equal(policy.inferenceErrors, 0);

	// Si la meilleure action est masquee, la suivante est choisie.
	const mask = new Array(ACTIONS.length).fill(0);
	mask[ACTIONS.indexOf("SHOOT_THREE")] = 1;
	const masked = policy.decide(makeView({ actionMask: mask }));
	assert.equal(masked[0].action, "SHOOT_THREE");
	assert.equal(masked[0].shotType, "threePointer");
});

test("schema v3 : le destinataire de passe est le slot choisi par le modele", () => {
	// makeView : porteur pid 1, equipe 0 ; coequipiers pids 2,3,4,5 => slots
	// PASS_TO_0..3 dans l'ordre des pid croissants (`passTargets`).
	const output = new Array(ACTIONS.length).fill(0);
	output[ACTIONS.indexOf("PASS_TO_2")] = 0.99;
	const policy = new NeuralPolicy({ forward: () => output });
	const decision = policy.decide(makeView());
	assert.equal(decision[0].action, "PASS_TO_2");
	assert.equal(
		decision[0].targetPid,
		4,
		"le slot 2 designe le 3e coequipier par pid croissant",
	);
	assert.equal(policy.inferenceErrors, 0);
});

test("heuristique : toute passe est indexee sur son destinataire (PASS_TO_<k>)", () => {
	const policy = new HeuristicPolicy();
	// Uniquement des passes disponibles : la decision doit etre une passe vers
	// un slot coherent avec `passTargets` sur la meme vue.
	const mask = new Array(ACTIONS.length).fill(0);
	for (let slot = 0; slot < 4; slot++) {
		mask[ACTIONS.indexOf(`PASS_TO_${slot}`)] = 1;
	}
	mask[ACTIONS.indexOf("DRIBBLE_TO")] = 1;
	for (let i = 0; i < 10; i++) {
		const view = makeView({ actionMask: mask, rng: new Rng(`pass-${i}`) });
		const decision = policy.decide(view);
		if (!decision[0].action.startsWith("PASS_TO_")) {
			continue; // l'heuristique peut preferer continuer a jouer
		}
		const slot = Number(decision[0].action.slice("PASS_TO_".length));
		const targets = passTargets(view.players, view.possession, view.handlerPid);
		assert.equal(
			decision[0].targetPid,
			targets[slot],
			`slot ${slot} incoherent avec le destinataire`,
		);
	}
});

test("neuronal : slot de passe impossible => repli heuristique", () => {
	const output = new Array(ACTIONS.length).fill(0);
	output[ACTIONS.indexOf("PASS_TO_3")] = 0.99; // slot valide
	const mask = new Array(ACTIONS.length).fill(0);
	mask[ACTIONS.indexOf("PASS_TO_3")] = 1;
	// Vue sans coequipier pour le slot 3 : seuls deux joueurs en attaque.
	const players = [];
	for (let i = 0; i < 10; i++) {
		const team = (i < 2 ? 0 : 1) as 0 | 1;
		players.push({
			pid: i + 1,
			team,
			x: 20 + i * 0.5,
			y: 4 + (i % 5),
			vx: 0,
			vy: 0,
			attrs,
			fouls: 0,
			stamina: 100,
			onCourt: true,
			assignedManPid: null,
		});
	}
	const policy = new NeuralPolicy({ forward: () => output });
	const decision = policy.decide(makeView({ players, actionMask: mask }));
	assert.equal(
		policy.inferenceErrors,
		1,
		"le slot sans destinataire doit tomber en repli",
	);
	assert.ok(ACTIONS.includes(decision[0].action));
});
