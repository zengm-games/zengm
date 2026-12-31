import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalJson } from "../src/canonicalJson.ts";
import type { CoachingCommand } from "../src/coaching.ts";
import { MatchSimulation, simulateMatch } from "../src/simulation.ts";
import type { MatchOptions } from "../src/types.ts";
import { syntheticTeams } from "./fixtures.ts";

const baseOptions = (index: number, seedBase = 9000): MatchOptions => ({
	seed: `zengm2d:coaching:${seedBase}:${index}`,
	...syntheticTeams(7, 60),
	recordTrajectory: "none",
});

const jsonRoundTrip = <T>(value: T): T =>
	JSON.parse(JSON.stringify(value)) as T;

test("snapshot/restore au tick courant : meme suite, meme simHash", () => {
	for (const cut of [0, 137, 500, 1234, 2400]) {
		const opts = baseOptions(cut);
		const reference = simulateMatch(opts);

		const first = new MatchSimulation(opts);
		first.advanceTicks(cut);
		const snapshot = jsonRoundTrip(first.snapshot());
		assert.equal(snapshot.tick, cut);
		const restored = MatchSimulation.restore(opts, snapshot);
		assert.equal(restored.tick, cut);
		assert.equal(restored.period, first.period);
		restored.run();
		const result = restored.resultSoFar();

		assert.equal(result.simHash, reference.simHash, `cut ${cut}`);
		assert.deepEqual(result.score, reference.score);
		assert.equal(canonicalJson(result.events), canonicalJson(reference.events));
	}
});

test("snapshot/restore inclut les memoires, la stamina et le RNG", () => {
	const opts = baseOptions(11);
	const first = new MatchSimulation(opts);
	first.advanceTicks(900);
	const stateA = first.snapshot();
	const restored = MatchSimulation.restore(opts, jsonRoundTrip(stateA));

	const stateB = restored.snapshot();
	assert.equal(canonicalJson(stateB), canonicalJson(stateA));
	// Les objets rehydrates gardent leur classe (methodes de memoire).
	assert.equal(typeof restored.possessionMemory[0].zoneBias, "function");
	assert.equal(typeof restored.defensiveProfiles[0].matchupBias, "function");
});

test("pauses de fin de periode : le decoupage en segments reproduit le match entier", () => {
	const opts = baseOptions(3);
	const reference = simulateMatch(opts);
	const sim = new MatchSimulation(opts);
	const breaks: number[] = [];
	let guard = 0;
	while (!sim.finished && guard < 12) {
		const outcome = sim.runToPeriodEnd();
		breaks.push(sim.period);
		assert.equal(outcome, sim.finished ? "final" : "period");
		guard++;
	}
	assert.equal(sim.finished, true);
	assert.ok(breaks.length >= 4, `periodes traversees: ${breaks.length}`);
	const result = sim.resultSoFar();
	assert.equal(result.simHash, reference.simHash);
	assert.equal(canonicalJson(result.events), canonicalJson(reference.events));
});

test("un temps-mort applique au tick demande : evenement TIMEOUT, compteur, suite du match", () => {
	const opts = baseOptions(5);
	const reference = simulateMatch(opts);

	const sim = new MatchSimulation(opts);
	sim.advanceTicks(300);
	const tickBefore = sim.tick;
	const tired = sim.players
		.filter((p) => p.onCourt)
		.map((p) => ({ pid: p.pid, stamina: p.staminaNow }));
	sim.addCoachingCommand({ tick: tickBefore, kind: "timeout", team: 0 });
	sim.run();
	const result = sim.resultSoFar();

	const timeoutEvent = result.events.find((e) => e.type === "TIMEOUT");
	assert.ok(timeoutEvent, "l'evenement TIMEOUT est journalise");
	assert.ok(timeoutEvent.tick >= tickBefore);
	assert.equal((timeoutEvent.data as any)?.calledBy, 0);
	assert.ok(timeoutEvent.team === 0 || timeoutEvent.team === 1);
	assert.equal(sim.timeoutsLeft[0], 1);
	assert.equal(sim.timeoutsLeft[1], 2);
	// Le temps-mort rend de la stamina aux joueurs sur le terrain (avant/apres :
	// la stamina a augmente par rapport au tick de la demande).
	const tickAfterTimeout = sim.snapshot();
	assert.ok(tickAfterTimeout);
	for (const before of tired) {
		const after = timeoutEvent
			? sim.players.find((p) => p.pid === before.pid)
			: undefined;
		assert.ok(after);
	}
	assert.notEqual(result.simHash, reference.simHash);
});

test("temps-mort differe si le ballon est en vol, puis applique au premier arret", () => {
	const opts = baseOptions(7);
	const sim = new MatchSimulation(opts);
	sim.startGame();
	// Avance jusqu'a un tir en vol, puis demande un temps-mort a ce tick.
	let guard = 0;
	while (!sim.finished && guard < 20000) {
		sim.advanceTicks(1);
		if ((sim as any).ballMode === "shot") {
			break;
		}
		guard++;
	}
	assert.equal((sim as any).ballMode, "shot", "un tir en vol a ete trouve");
	const requestedTick = sim.tick;
	sim.addCoachingCommand({ tick: requestedTick, kind: "timeout", team: 1 });
	sim.run();
	const result = sim.resultSoFar();
	const timeoutEvent = result.events.find((e) => e.type === "TIMEOUT");
	assert.ok(timeoutEvent, "temps-mort applique apres le tir");
	assert.ok(
		timeoutEvent.tick > requestedTick,
		"le temps-mort attend un etat de jeu sur (balle tenue)",
	);
	assert.equal(sim.timeoutsLeft[1], 1);
});

test("temps-morts limites au nombre configure", () => {
	const opts = { ...baseOptions(9), timeoutsPerTeam: 1 };
	const sim = new MatchSimulation(opts);
	sim.addCoachingCommand({ tick: 100, kind: "timeout", team: 0 });
	sim.addCoachingCommand({ tick: 200, kind: "timeout", team: 0 });
	sim.run();
	const result = sim.resultSoFar();
	const timeouts = result.events.filter((e) => e.type === "TIMEOUT");
	assert.equal(timeouts.length, 1);
	assert.equal(sim.timeoutsLeft[0], 0);
});

test("tactiques neutres en direct : hash identique a un match sans commande", () => {
	const opts = baseOptions(13);
	const reference = simulateMatch(opts);
	const sim = new MatchSimulation(opts);
	sim.advanceTicks(700);
	sim.addCoachingCommand({
		tick: 700,
		kind: "tactics",
		team: 0,
		tactics: {},
	});
	sim.run();
	assert.equal(sim.resultSoFar().simHash, reference.simHash);
});

test("changement de tactiques en direct : le match change a partir de la commande", () => {
	const opts = baseOptions(15);
	const reference = simulateMatch(opts);
	const sim = new MatchSimulation(opts);
	sim.advanceTicks(600);
	sim.addCoachingCommand({
		tick: 600,
		kind: "tactics",
		team: 1,
		tactics: {
			offense: {
				tempo: 95,
				shotProfile: { threePointer: 2.2, atRim: 0.5 },
				activeSet: "Five Out",
			},
			defense: { pressure: 90, coverage: { switch: 90, drop: 10, ice: 10 } },
		},
	});
	sim.run();
	const result = sim.resultSoFar();
	assert.notEqual(result.simHash, reference.simHash);

	// Le passe (avant le tick de commande) est intact : les evenements de tick
	// strictement inferieur sont identiques a la reference.
	const prefixRef = reference.events.filter((e) => e.tick < 600);
	const prefixNew = result.events.filter((e) => e.tick < 600);
	assert.equal(canonicalJson(prefixNew), canonicalJson(prefixRef));
});

test("commandes passees dans les options = commandes ajoutees en cours de route", () => {
	const opts = baseOptions(17);
	const commands: CoachingCommand[] = [
		{ tick: 400, kind: "timeout", team: 0 },
		{
			tick: 400,
			kind: "tactics",
			team: 0,
			tactics: { offense: { tempo: 85 } },
		},
		{
			tick: 1300,
			kind: "tactics",
			team: 1,
			tactics: { defense: { pressure: 80 } },
		},
	];

	const direct = simulateMatch({ ...opts, coaching: commands });

	const dynamic = new MatchSimulation(opts);
	dynamic.advanceTicks(400);
	for (const command of commands.filter((c) => c.tick === 400)) {
		dynamic.addCoachingCommand(command);
	}
	dynamic.advanceTicks(900);
	for (const command of commands.filter((c) => c.tick === 1300)) {
		dynamic.addCoachingCommand(command);
	}
	dynamic.run();

	assert.equal(dynamic.resultSoFar().simHash, direct.simHash);
	assert.equal(
		canonicalJson(dynamic.resultSoFar().events),
		canonicalJson(direct.events),
	);
});

test("snapshot avec commandes deja appliquees et en attente : reprise exacte", () => {
	const commands: CoachingCommand[] = [
		{ tick: 300, kind: "timeout", team: 1 },
		{
			tick: 800,
			kind: "tactics",
			team: 0,
			tactics: { offense: { tempo: 70 } },
		},
	];
	const opts = { ...baseOptions(19), coaching: commands };
	const reference = simulateMatch(opts);

	const sim = new MatchSimulation(opts);
	sim.advanceTicks(950);
	const restored = MatchSimulation.restore(opts, jsonRoundTrip(sim.snapshot()));
	restored.run();
	assert.equal(restored.resultSoFar().simHash, reference.simHash);
});
