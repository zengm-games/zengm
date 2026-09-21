import { test } from "node:test";
import assert from "node:assert/strict";
import { NBA_CONFIG, FIBA_CONFIG } from "../src/sportConfig.ts";
import { attackHoop, clampPosition, distance, freeThrowSpot, isThreePoint, reboundSpot } from "../src/court.ts";

test("geometrie : paniers symetriques", () => {
	const h0 = attackHoop(0, 1, NBA_CONFIG);
	const h1 = attackHoop(1, 1, NBA_CONFIG);
	// Les deux paniers sont symetriques par rapport au centre du terrain.
	assert.ok(Math.abs(h0.x + h1.x - NBA_CONFIG.courtLength) < 1e-9);
	assert.ok(Math.abs(h0.x - 1.575) < 1e-9 || Math.abs(h0.x - (NBA_CONFIG.courtLength - 1.575)) < 1e-9);
	assert.equal(h0.y, NBA_CONFIG.courtWidth / 2);
});

test("changement de cote a la mi-temps", () => {
	const first = attackHoop(0, 1, NBA_CONFIG);
	const second = attackHoop(0, 3, NBA_CONFIG);
	assert.notEqual(first.x, second.x);
});

test("arc a 3 points", () => {
	const hoop = attackHoop(0, 1, NBA_CONFIG);
	const far = { x: hoop.x + 8, y: hoop.y };
	const near = { x: hoop.x + 4, y: hoop.y };
	assert.equal(isThreePoint(far, hoop, NBA_CONFIG), true);
	assert.equal(isThreePoint(near, hoop, NBA_CONFIG), false);
	// La ligne FIBA est plus proche du cercle que la ligne NBA.
	const fibaPoint = { x: hoop.x + 7, y: hoop.y };
	assert.equal(isThreePoint(fibaPoint, hoop, FIBA_CONFIG), true);
	assert.equal(isThreePoint(fibaPoint, hoop, NBA_CONFIG), false);
});

test("bornage des positions", () => {
	const clamped = clampPosition(-4, 99, NBA_CONFIG);
	assert.equal(clamped.x, 0.5);
	assert.ok(clamped.y <= NBA_CONFIG.courtWidth - 0.5);
});

test("lancer franc place devant le panier", () => {
	const hoop = attackHoop(0, 1, NBA_CONFIG);
	const spot = freeThrowSpot(hoop, 0);
	// Le lancer franc se situe entre le panier et le milieu du terrain.
	assert.ok(Math.abs(spot.x - hoop.x) > 0, "le lancer franc ne peut pas etre sur le panier");
	assert.ok(Math.abs(spot.x - NBA_CONFIG.courtLength / 2) < Math.abs(hoop.x - NBA_CONFIG.courtLength / 2));
	assert.equal(spot.y, hoop.y);
	assert.ok(Math.abs(distance(spot, hoop) - (4.6 - 1.575)) < 1e-9);
});

test("zone de rebond coherente avec le type de tir", () => {
	const hoop = attackHoop(0, 1, NBA_CONFIG);
	const long = reboundSpot("threePointer", hoop, false, NBA_CONFIG);
	const short = reboundSpot("atRim", hoop, false, NBA_CONFIG);
	assert.ok(distance(long, hoop) > distance(short, hoop));
});
