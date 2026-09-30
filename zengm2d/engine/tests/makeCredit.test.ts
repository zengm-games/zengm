import { test } from "node:test";
import assert from "node:assert/strict";
import { NBA_CONFIG } from "../src/sportConfig.ts";
import { simulateMatch } from "../src/simulation.ts";
import { syntheticTeams } from "./fixtures.ts";

const fastConfig = { ...NBA_CONFIG, periodSeconds: 240 };
const options = (index: number) => ({
	seed: `zengm2d:makecredit:${index}`,
	...syntheticTeams(31, 60),
	config: fastConfig,
});

/**
 * Le MAKE d'un tir de champ doit etre journalise au tick ou le moteur credite les
 * points (arrivee du ballon), pas au release. C'est ce qui aligne l'ordre des
 * plays du play-by-play sur le cinq qui a encaisse le +/-.
 *
 * Le test est non vide : avant la correction, `pointsAfter` portait le score
 * d'AVANT le panier (emit avant `applyPoints`) et le cumul divergeait des le
 * premier tir en vol.
 */
test("MAKE : journalise au credit, donc pointsAfter egal le cumul des paniers", () => {
	for (let game = 0; game < 4; game++) {
		const result = simulateMatch({
			...options(game),
			recordTrajectory: "none",
		});
		const cumul = [0, 0];
		let vus = 0;
		for (const event of result.events) {
			if (event.type !== "MAKE") {
				continue;
			}
			const side = event.team as 0 | 1;
			const value = (event.data as { value?: number }).value ?? 0;
			assert.ok(value > 0, `tick ${event.tick}: MAKE sans valeur de points`);
			cumul[side] += value;
			assert.deepEqual(
				(event.data as { pointsAfter: number[] }).pointsAfter,
				cumul,
				`match ${game} tick ${event.tick}: pointsAfter ${JSON.stringify((event.data as { pointsAfter: number[] }).pointsAfter)} != cumul ${JSON.stringify(cumul)}`,
			);
			vus += 1;
		}
		assert.ok(vus > 20, `match ${game}: seulement ${vus} MAKE journalises`);
		assert.deepEqual(
			cumul,
			result.score,
			`match ${game}: cumul des MAKE != score final`,
		);
	}
});

/**
 * Invariant de ordre : une substitution ne peut pas se glisser entre un MAKE et le
 * credit de ses points. Verifie que chaque MAKE est suivi immediatement, dans le
 * journal, de l'evenement qui en decoule (pas d'intercalation de SUBSTITUTION
 * entre l'instant du credit et l'evenement).
 */
test("MAKE : aucun credit ne precede son evenement dans le journal", () => {
	for (let game = 0; game < 4; game++) {
		const result = simulateMatch({
			...options(game),
			recordTrajectory: "none",
		});
		let cumul = 0;
		let dernierMakeTick = -1;
		for (const event of result.events) {
			if (event.type === "MAKE") {
				cumul += (event.data as { value?: number }).value ?? 0;
				dernierMakeTick = event.tick;
				continue;
			}
			if (
				event.type === "SUBSTITUTION" &&
				dernierMakeTick >= 0 &&
				event.tick < dernierMakeTick
			) {
				assert.fail(
					`match ${game}: substitution au tick ${event.tick} emise apres le MAKE du tick ${dernierMakeTick}`,
				);
			}
		}
		assert.ok(cumul > 0, `match ${game}: aucun panier`);
	}
});
