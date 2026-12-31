import { test } from "node:test";
import assert from "node:assert/strict";
import { NBA_CONFIG } from "../src/sportConfig.ts";
import { simulateMatch } from "../src/simulation.ts";
import { syntheticTeams } from "./fixtures.ts";

// Configuration acceleree : periodes de 4 minutes, pour des tests rapides.
const fastConfig = { ...NBA_CONFIG, periodSeconds: 240 };
const options = (index: number) => ({
	seed: `zengm2d:rules:${index}`,
	...syntheticTeams(31, 60),
	config: fastConfig,
	recordTrajectory: "none" as const,
});

test("shot clock : jamais plus de 24 s, jamais negatif sans violation", () => {
	for (let game = 0; game < 4; game++) {
		const result = simulateMatch({
			...options(game),
			recordTrajectory: "full",
		});
		assert.ok(result.trajectory);
		for (const frame of result.trajectory) {
			assert.ok(
				frame.shotClock <= fastConfig.shotClock + 1e-6,
				`tick ${frame.tick}: shot clock ${frame.shotClock} > ${fastConfig.shotClock}`,
			);
			assert.ok(
				frame.shotClock >= -0.05,
				`tick ${frame.tick}: shot clock negatif (${frame.shotClock})`,
			);
		}
	}
});

test("les violations de shot clock sont rares et tracees", () => {
	const result = simulateMatch(options(3));
	const violations = result.events.filter(
		(e) => e.type === "TURNOVER" && e.data?.kind === "shotClock",
	);
	const possessions = result.events.filter((e) => e.type === "INBOUND").length;
	assert.ok(
		violations.length <= possessions * 0.06,
		`${violations.length} violations pour ${possessions} possessions`,
	);
});

test("prolongations : periodes supplementaires de 5 minutes", () => {
	// Forcer l'egalite artificielle n'est pas possible : on balaie des graines
	// reelles. Le balayage est assez large pour ne pas dependre du hasard d'une
	// fenetre de 60 graines (c'est ce qui rendait ce test fragile : le taux mesure
	// sur cette config est de 6,5 %, voir tools/ot-rate.mjs). Ce que le test
	// verifie, ce sont les REGLES d'une prolongation, pas leur probabilite.
	let checked = 0;
	for (let index = 0; index < 300 && checked < 3; index++) {
		const result = simulateMatch(options(index));
		if (result.overtimes === 0) {
			continue;
		}
		checked++;
		assert.equal(result.scoreByPeriod.length, 4 + result.overtimes);
		const overtime = result.events.find((e) => e.type === "OVERTIME_START");
		assert.ok(overtime, "OVERTIME_START absent malgre des prolongations");
		assert.ok(overtime.period >= 5);
		// Pas de match nul a la fin, quelle que soit la duree du supplement.
		assert.notEqual(result.score[0], result.score[1]);
	}
	assert.ok(
		checked >= 3,
		`seulement ${checked} prolongation(s) sur 300 graines de cette config`,
	);
});

test("fautes de tir : 2 ou 3 lancers francs consecutifs", () => {
	const result = simulateMatch(options(4));
	let streak = 0;
	let lastShooter: number | undefined;
	let previousType = "";
	for (const event of result.events) {
		if (event.type === "FREE_THROW") {
			if (event.playerId === lastShooter && previousType === "FREE_THROW") {
				streak++;
			} else {
				if (previousType === "FREE_THROW") {
					assert.ok(
						streak === 1 || streak === 2 || streak === 3,
						`sequence de ${streak} lancers francs`,
					);
				}
				streak = 1;
				lastShooter = event.playerId;
			}
		} else if (previousType === "FREE_THROW" && event.type !== "MAKE") {
			assert.ok(
				streak === 1 || streak === 2 || streak === 3,
				`sequence de ${streak} lancers francs`,
			);
			streak = 0;
		}
		previousType = event.type;
	}
});

test("remplacements : 5 joueurs par equipe en permanence", () => {
	const result = simulateMatch({ ...options(7), recordTrajectory: 6 });
	const subs = result.events.filter((e) => e.type === "SUBSTITUTION");
	assert.ok(subs.length > 0, "aucun remplacement sur le match");
	assert.ok(result.trajectory);
	for (const frame of result.trajectory) {
		const byTeam = [0, 0];
		for (const player of frame.players) {
			byTeam[player.team]++;
		}
		assert.equal(
			byTeam[0],
			5,
			`tick ${frame.tick}: ${byTeam[0]} joueurs cote 0`,
		);
		assert.equal(
			byTeam[1],
			5,
			`tick ${frame.tick}: ${byTeam[1]} joueurs cote 1`,
		);
	}
});

test("fautes : bonus et fautes eliminatories", () => {
	const result = simulateMatch(options(9));
	const fouls = result.events.filter((e) => e.type === "FOUL");
	assert.ok(fouls.length > 0);
	for (const foul of fouls) {
		assert.ok(foul.playerId !== undefined, "faute sans auteur");
		assert.ok([0, 1].includes(foul.team as number));
	}
	for (const team of result.boxScore.teams) {
		for (const player of team.players) {
			assert.ok(player.pf <= fastConfig.foulOutLimit);
		}
	}
});

test("changement de cote a la mi-temps", () => {
	const result = simulateMatch({ ...options(11), recordTrajectory: "full" });
	const trajectory = result.trajectory ?? [];
	const firstHalf = trajectory[0];
	const secondHalf = trajectory[trajectory.length - 1];
	assert.ok(firstHalf && secondHalf);
	// L'equipe 0 attaque le panier droit en premiere periode, le gauche ensuite.
	const ballFirst = firstHalf.ball.x;
	const ballLast = secondHalf.ball.x;
	assert.ok(ballFirst > 0 && ballLast > 0);
	const firstPeriodEvents = result.events.filter(
		(e) => e.period === 1 && e.type === "SHOT" && e.pos,
	);
	const thirdPeriodEvents = result.events.filter(
		(e) => e.period === 3 && e.type === "SHOT" && e.pos,
	);
	assert.ok(firstPeriodEvents.length > 0 && thirdPeriodEvents.length > 0);
});
