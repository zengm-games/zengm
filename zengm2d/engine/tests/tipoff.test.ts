import { test } from "node:test";
import assert from "node:assert/strict";
import { NBA_CONFIG, FIBA_CONFIG } from "../src/sportConfig.ts";
import { MatchSimulation } from "../src/simulation.ts";
import { syntheticTeams } from "./fixtures.ts";

test("entre-deux : chaque equipe dans sa moitie, dix joueurs espaces", () => {
	for (const config of [NBA_CONFIG, FIBA_CONFIG]) {
		const sim = new MatchSimulation({
			seed: "zengm2d:tipoff:0",
			...syntheticTeams(7, 60),
			config,
			recordTrajectory: "none",
		});
		sim.startGame();
		const frame = sim.currentFrame();
		assert.equal(frame.players.length, 10);
		const cx = config.courtLength / 2;
		const cy = config.courtWidth / 2;
		let minPair = Infinity;
		for (let i = 0; i < frame.players.length; i++) {
			const a = frame.players[i]!;
			// Chaque equipe se place dans sa propre moitie (elle y defend au Q1).
			if (a.team === 0) {
				assert.ok(a.x < cx, `domicile hors de sa moitie : x=${a.x}`);
			} else {
				assert.ok(a.x > cx, `exterieur hors de sa moitie : x=${a.x}`);
			}
			for (let j = i + 1; j < frame.players.length; j++) {
				const b = frame.players[j]!;
				minPair = Math.min(minPair, Math.hypot(a.x - b.x, a.y - b.y));
			}
		}
		// Les sauteurs se font face sur la ligne mediane, sans se chevaucher.
		const nearCenter = frame.players.filter(
			(p) => Math.hypot(p.x - cx, p.y - cy) < 1.0,
		);
		assert.equal(nearCenter.length, 2);
		assert.equal(new Set(nearCenter.map((p) => p.team)).size, 2);
		// Aucun amas : l'ancien cercle unique de 2,4 m laissait 1,5 m au mieux.
		assert.ok(minPair >= 1.3, `deux joueurs a ${minPair.toFixed(2)} m au saut`);
	}
});
