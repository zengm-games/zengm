import { test } from "node:test";
import assert from "node:assert/strict";
import { simulateMatch } from "../src/simulation.ts";
import { NBA_CONFIG } from "../src/sportConfig.ts";
import { syntheticTeams } from "./fixtures.ts";

/**
 * Invariant de continuite : aucun joueur present sur deux frames consecutives
 * ne peut se deplacer plus vite que sa vitesse maximale (+ la marge de
 * separation des corps). Verrouille les anciennes teleportations des lancers
 * francs, des remplaçants entrant a (0,0) et de l'entre-deux.
 */
test("continuite : aucun saut de position entre deux ticks, remplaçants au banc", () => {
	const config = { ...NBA_CONFIG, periodSeconds: 240 };
	const { home, away } = syntheticTeams(7, 60);
	const result = simulateMatch({
		seed: "zengm2d:continuity:a",
		home,
		away,
		config,
		recordTrajectory: "full",
	});
	const trajectory = result.trajectory;
	assert.ok(trajectory && trajectory.length > 1000);

	const dt = 1 / config.ticksPerSecond;
	// 5,9 m/s max + une poussee de separation de 4 voisins (4 x 0,02 m) + arrondi.
	const maxStep = 5.9 * dt + 4 * 0.02 + 0.02;
	let maxDisplacement = 0;
	let maxWorst: string | undefined;
	let frozenFrames = 0;
	let entryCount = 0;

	for (let i = 1; i < trajectory.length; i++) {
		const previous = trajectory[i - 1]!;
		const frame = trajectory[i]!;
		if (frame.clockFrozen) {
			frozenFrames++;
		}
		const previousByPid = new Map(
			previous.players.map((player) => [player.pid, player]),
		);
		for (const player of frame.players) {
			const before = previousByPid.get(player.pid);
			if (!before) {
				// Entrant en cours de match : il doit surgir du banc (cote de son
				// equipe), dans les limites du terrain, jamais de (0,0).
				entryCount++;
				assert.ok(
					player.x >= 0.45 &&
						player.x <= config.courtLength - 0.45 &&
						player.y >= 0.45 &&
						player.y <= config.courtWidth - 0.45,
					`entrant ${player.pid} hors terrain a (${player.x}, ${player.y})`,
				);
				if (player.team === 0) {
					assert.ok(player.y <= 1.2, `entrant domicile a y=${player.y}`);
				} else {
					assert.ok(
						player.y >= config.courtWidth - 1.2,
						`entrant exterieur a y=${player.y}`,
					);
				}
				continue;
			}
			const displacement = Math.hypot(player.x - before.x, player.y - before.y);
			if (displacement > maxDisplacement) {
				maxDisplacement = displacement;
				maxWorst = `tick ${frame.tick} pid ${player.pid} : ${displacement.toFixed(3)} m`;
			}
		}
	}

	assert.ok(frozenFrames > 0, "aucune sequence de lancers francs");
	assert.ok(entryCount > 0, "aucun remplacement observe");
	assert.ok(
		maxDisplacement <= maxStep,
		`saut detecte (${maxWorst}) > ${maxStep.toFixed(3)} m`,
	);
});
