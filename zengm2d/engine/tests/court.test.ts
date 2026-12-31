import { test } from "node:test";
import assert from "node:assert/strict";
import { NBA_CONFIG, FIBA_CONFIG } from "../src/sportConfig.ts";
import type { Vec2 } from "../src/court.ts";
import {
	attackHoop,
	clampPosition,
	distance,
	freeThrowSpot,
	isThreePoint,
	OFFENSE_SPOTS,
	reboundSpot,
	widestSpotSubset,
} from "../src/court.ts";

test("geometrie : paniers symetriques", () => {
	const h0 = attackHoop(0, 1, NBA_CONFIG);
	const h1 = attackHoop(1, 1, NBA_CONFIG);
	// Les deux paniers sont symetriques par rapport au centre du terrain.
	assert.ok(Math.abs(h0.x + h1.x - NBA_CONFIG.courtLength) < 1e-9);
	assert.ok(
		Math.abs(h0.x - 1.575) < 1e-9 ||
			Math.abs(h0.x - (NBA_CONFIG.courtLength - 1.575)) < 1e-9,
	);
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
	assert.ok(
		Math.abs(spot.x - hoop.x) > 0,
		"le lancer franc ne peut pas etre sur le panier",
	);
	assert.ok(
		Math.abs(spot.x - NBA_CONFIG.courtLength / 2) <
			Math.abs(hoop.x - NBA_CONFIG.courtLength / 2),
	);
	assert.equal(spot.y, hoop.y);
	assert.ok(Math.abs(distance(spot, hoop) - (4.6 - 1.575)) < 1e-9);
});

test("zone de rebond coherente avec le type de tir", () => {
	const hoop = attackHoop(0, 1, NBA_CONFIG);
	const long = reboundSpot("threePointer", hoop, false, NBA_CONFIG);
	const short = reboundSpot("atRim", hoop, false, NBA_CONFIG);
	assert.ok(distance(long, hoop) > distance(short, hoop));
});

/**
 * Le spacing attaque est la couche que la comparaison cinematique a visee : la
 * carte doit ressembler a un demi-terrain de NBA et l'affectation doit repartir
 * les cinq hommes, pas seulement les eloigner du porteur.
 */

const spreadOf = (points: Vec2[]): number => {
	let worst = Infinity;
	for (let i = 0; i < points.length; i++) {
		for (let j = i + 1; j < points.length; j++) {
			worst = Math.min(worst, distance(points[i], points[j]));
		}
	}
	return worst;
};

test("spacing : la carte des spots couvre le demi-terrain reel", () => {
	const hoop = attackHoop(0, 1, NBA_CONFIG);
	const spots = OFFENSE_SPOTS(hoop, NBA_CONFIG);
	assert.equal(spots.length, 6);
	// Deux corners presses contre la ligne de fond, de cote et d'autre.
	const corners = spots.filter(
		(s) => Math.abs(s.y - hoop.y) > 5.5 && Math.abs(s.x - hoop.x) < 3,
	);
	assert.equal(
		corners.length,
		2,
		"les corners doivent etre pres de la ligne de fond",
	);
	// Un homme a plus de 8 m (tete de raquette), un pres du cercle (poste).
	assert.ok(Math.max(...spots.map((s) => distance(s, hoop))) > 8);
	assert.ok(Math.min(...spots.map((s) => distance(s, hoop))) < 4);
	for (const s of spots) {
		assert.deepEqual(
			clampPosition(s.x, s.y, NBA_CONFIG),
			s,
			`spot hors terrain (${s.x}, ${s.y})`,
		);
	}
});

test("spacing : l'affectation rend la meilleure repartition possible", () => {
	const hoop = attackHoop(0, 1, NBA_CONFIG);
	const spots = OFFENSE_SPOTS(hoop, NBA_CONFIG);
	const handler = { x: hoop.x - 8.7, y: hoop.y };
	const chosen = widestSpotSubset(spots, handler, 4);
	assert.equal(chosen.length, 4);
	assert.equal(
		new Set(chosen.map((s) => `${s.x}:${s.y}`)).size,
		4,
		"deux hommes sur le meme spot",
	);

	// Force brute independante sur les 15 combinaisons : la recursion doit tomber
	// sur la meme distance minimale entre deux hommes.
	let best = -Infinity;
	for (let a = 0; a < 6; a++) {
		for (let b = a + 1; b < 6; b++) {
			for (let c = b + 1; c < 6; c++) {
				for (let d = c + 1; d < 6; d++) {
					best = Math.max(
						best,
						spreadOf([spots[a], spots[b], spots[c], spots[d], handler]),
					);
				}
			}
		}
	}
	assert.ok(
		Math.abs(spreadOf([...chosen, handler]) - best) < 1e-9,
		`repartition ${spreadOf([...chosen, handler]).toFixed(2)} m au lieu de ${best.toFixed(2)} m`,
	);
	// Et le resultat etale l'attaque sur la largeur du terrain.
	assert.ok(
		Math.max(...chosen.map((s) => s.y)) - Math.min(...chosen.map((s) => s.y)) >
			10,
		"les attaquants ne couvrent pas la largeur du terrain",
	);
});

test("spacing : l'affectation est deterministe et bornee", () => {
	const hoop = attackHoop(1, 3, NBA_CONFIG);
	const spots = OFFENSE_SPOTS(hoop, NBA_CONFIG);
	const handler = { x: hoop.x - 5, y: 2 };
	assert.deepEqual(
		widestSpotSubset(spots, handler, 3),
		widestSpotSubset(spots, handler, 3),
	);
	assert.deepEqual(widestSpotSubset(spots, handler, 0), []);
	assert.equal(
		widestSpotSubset(spots, handler, 9).length,
		spots.length,
		"k trop grand rend la carte",
	);
	assert.equal(
		widestSpotSubset(spots, handler, 5).length,
		5,
		"un attacker de moins doit etre place",
	);
});
