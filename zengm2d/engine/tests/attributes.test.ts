import { test } from "node:test";
import assert from "node:assert/strict";
import {
	deriveEngineAttributes,
	maxPlayerSpeed,
	ZENGM_RATINGS_ORDER,
} from "../src/attributes.ts";

test("l'ordre des ratings correspond a ZenGM", () => {
	assert.deepEqual(ZENGM_RATINGS_ORDER, [
		"hgt",
		"stre",
		"spd",
		"jmp",
		"endu",
		"ins",
		"dnk",
		"ft",
		"fg",
		"tp",
		"oiq",
		"diq",
		"drb",
		"pss",
		"reb",
	]);
});

test("joueur complet : attributs coherents", () => {
	const attrs = deriveEngineAttributes([
		70, 65, 80, 70, 75, 60, 65, 80, 62, 55, 71, 68, 66, 74, 58,
	]);
	assert.equal(attrs.speed, 80);
	assert.equal(attrs.passing, 74);
	assert.ok(attrs.insideShooting > 50 && attrs.insideShooting < 90);
	assert.ok(attrs.height > 1.9 && attrs.height < 2.2);
	// Bareme 1.14.0 : 4,0 a 5,9 m/s (l'ancien 4,5-8 promettait des sprints inatteignables).
	assert.ok(maxPlayerSpeed(attrs) > 4.9 && maxPlayerSpeed(attrs) < 6.2);
});

test("tableau tronque : valeurs par defaut, jamais undefined", () => {
	const attrs = deriveEngineAttributes([50, 50]);
	for (const [key, value] of Object.entries(attrs)) {
		assert.ok(Number.isFinite(value as number), `${key} non fini`);
	}
	assert.equal(attrs.passing, 50);
});

test("tableau vide : profil median", () => {
	const attrs = deriveEngineAttributes([]);
	assert.equal(attrs.speed, 50);
	assert.ok(Number.isFinite(attrs.freeThrow));
});

test("valeurs hors bornes ramenees dans 0..100", () => {
	const attrs = deriveEngineAttributes([
		999, -50, 200, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
	]);
	assert.ok(attrs.speed <= 100);
	assert.ok(attrs.rebounding >= 0);
});
