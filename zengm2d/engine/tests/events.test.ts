import { test } from "node:test";
import assert from "node:assert/strict";
import { EVENTS_SCHEMA, EventLog } from "../src/events.ts";
import { simulateMatch } from "../src/simulation.ts";
import { syntheticTeams } from "./fixtures.ts";

const result = simulateMatch({
	seed: "zengm2d:events:1",
	...syntheticTeams(11, 60),
	recordTrajectory: "none",
});

test("seq strictement croissant, schema conforme", () => {
	let previous = -1;
	for (const event of result.events) {
		assert.equal(event.schema, EVENTS_SCHEMA);
		assert.ok(event.seq > previous, `seq non croissant a ${event.seq}`);
		previous = event.seq;
		assert.ok(event.tick >= 0);
		assert.ok(event.period >= 1);
		assert.ok(event.clock >= 0 && event.clock <= 12 * 60);
	}
	assert.equal(result.events[0].type, "PERIOD_START");
	assert.equal(result.events[result.events.length - 1].type, "FINAL");
});

test("chaque MAKE de tir suit un SHOT de meme valeur", () => {
	let pendingShot: { value: number; playerId?: number } | null = null;
	for (const event of result.events) {
		if (event.type === "SHOT") {
			pendingShot = { value: event.data?.value as number, playerId: event.playerId };
		} else if (event.type === "MAKE") {
			const shotType = event.data?.shotType;
			if (shotType === "ft") {
				continue;
			}
			assert.ok(pendingShot, "MAKE sans SHOT");
			assert.equal(event.data?.value, pendingShot?.value, "valeur de tir incoherente");
			assert.equal(event.playerId, pendingShot?.playerId, "tireur incoherent");
			pendingShot = null;
		} else if (event.type === "REBOUND" || event.type === "TURNOVER") {
			pendingShot = null;
		}
	}
});

test("chaque MISS de tir suit un SHOT", () => {
	const shots: Record<number, number> = {};
	let misses = 0;
	let makes = 0;
	for (const event of result.events) {
		if (event.type === "SHOT") {
			shots[event.playerId ?? -1] = (shots[event.playerId ?? -1] ?? 0) + 1;
		} else if (event.type === "MISS") {
			misses++;
		} else if (event.type === "MAKE" && event.data?.shotType !== "ft") {
			makes++;
		}
	}
	// Un tir contre produit a la fois un BLOCK et un MISS : chaque SHOT non
	// transforme en panier donne bien exactement une issue (panier ou echec).
	assert.equal(makes + misses, result.events.filter((e) => e.type === "SHOT").length);
});

test("les fautes de tir donnent des lancers francs", () => {
	const shootingFouls = result.events.filter((e) => e.type === "FOUL" && e.data?.shooting === true);
	const freeThrows = result.events.filter((e) => e.type === "FREE_THROW");
	assert.ok(shootingFouls.length > 0, "aucune faute de tir sur le match");
	assert.ok(freeThrows.length >= shootingFouls.length, "moins de lancers francs que de fautes de tir");
});

test("perte de balle : chaque STEAL suit un TURNOVER", () => {
	let lastTurnover: number | null = null;
	for (const event of result.events) {
		if (event.type === "TURNOVER") {
			lastTurnover = event.seq;
		} else if (event.type === "STEAL") {
			assert.ok(lastTurnover !== null && event.seq === lastTurnover + 1, "STEAL sans TURNOVER immediat");
		}
	}
});

test("EventLog : comptage et dernier evenement", () => {
	const log = new EventLog();
	log.emit({ tick: 0, clock: 720, period: 1, type: "PERIOD_START", team: null });
	log.emit({ tick: 5, clock: 719, period: 1, type: "TIP_OFF", team: 0 });
	assert.equal(log.count("PERIOD_START"), 1);
	assert.equal(log.lastOf("TIP_OFF")?.tick, 5);
	assert.equal(log.lastOf("FINAL"), undefined);
});
