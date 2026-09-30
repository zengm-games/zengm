import { test } from "node:test";
import assert from "node:assert/strict";
import { createEmptyPlayerStats } from "../src/boxscore.ts";
import {
	FATIGUE_ACCEL_PENALTY,
	fatigueMultiplier,
	steerPlayer,
} from "../src/physics.ts";
import {
	FATIGUE_SHOOT_PENALTY,
	freeThrowProbability,
	shotMakeProbability,
} from "../src/shooting.ts";
import { emptyAttributes } from "../src/attributes.ts";
import { NBA_CONFIG } from "../src/sportConfig.ts";
import { MatchSimulation } from "../src/simulation.ts";
import { syntheticTeams } from "./fixtures.ts";
import type { SimPlayer } from "../src/types.ts";

/**
 * La stamina etait un compteur sans emploi : elle se vidait tick par tick depuis
 * la version 1.0, sans lecteur et sans recuperation — `endu` mesurait 0,0 %
 * d'effet sur les 12 indicateurs de `tools/sensitivity.mjs`. Depuis 1.6.0, le
 * solde borne l'acceleration et le banc rend des points. Ces tests pincent les
 * deux moities, et surtout le fait que la fatigue **se voit dans la course**.
 */

const player = (pid: number, stamina: number): SimPlayer => ({
	pid,
	team: 0,
	idx: 0,
	name: `Joueur ${pid}`,
	pos: "F",
	jersey: pid,
	attrs: { ...emptyAttributes(), speed: 80, jumping: 80, endurance: 60 },
	ratings: [],
	x: 0,
	y: 0,
	vx: 0,
	vy: 0,
	onCourt: true,
	playedThisGame: true,
	startedGame: true,
	fouls: 0,
	injured: false,
	injuryGamesRemaining: 0,
	secondsPlayed: 0,
	secondsThisStint: 0,
	staminaNow: stamina,
	stat: createEmptyPlayerStats(),
	targetX: 0,
	targetY: 0,
	role: "starter",
	assignedManPid: null,
});

/** Distance parcourue en `ticks` vers une cible a `lead` metres, a stamina donnee. */
const sprint = (stamina: number, ticks = 90, lead = 6): number => {
	const p = player(1, stamina);
	p.targetX = lead;
	for (let i = 0; i < ticks; i++) {
		steerPlayer(p, 1 / NBA_CONFIG.ticksPerSecond, NBA_CONFIG);
	}
	return Math.hypot(p.x, p.y);
};

test("fatigue : le multiplicateur est borne, monotone et sans effet ballon a plat", () => {
	assert.equal(fatigueMultiplier(100), 1);
	assert.ok(
		Math.abs(fatigueMultiplier(0) - (1 - FATIGUE_ACCEL_PENALTY)) < 1e-12,
	);
	assert.ok(fatigueMultiplier(60) > fatigueMultiplier(40));
	// Bornes : une stamina hors intervalle ne donne jamais un coefficient fou.
	assert.equal(fatigueMultiplier(140), 1);
	assert.ok(
		Math.abs(fatigueMultiplier(-20) - (1 - FATIGUE_ACCEL_PENALTY)) < 1e-12,
	);
});

/**
 * Le coeur de la loi n'est pas sa pente mais sa forme : perdre 10 points de
 * stamina doit couter beaucoup plus bas que haut. Une loi lineaire faisait payer
 * le meme prix des deux bouts, ce qui est faux et — mesure du 26/09 — invisible
 * dans les stats comme dans le jeu.
 */
test("fatigue : un cran de stamina perdu coute plus cher quand on est bas", () => {
	const cost = (from: number) =>
		fatigueMultiplier(from - 10) * -1 + fatigueMultiplier(from);
	const haut = cost(95);
	const milieu = cost(55);
	const bas = cost(15);
	assert.ok(
		haut > 0 && milieu > haut,
		`le milieu (${milieu.toFixed(3)}) ne coute pas plus que le haut (${haut.toFixed(3)})`,
	);
	assert.ok(
		bas > milieu * 1.5,
		`le bas (${bas.toFixed(3)}) ne coute pas franchement plus que le milieu (${milieu.toFixed(3)})`,
	);
	assert.ok(
		bas > haut * 8,
		`asymetrie trop faible : ${bas.toFixed(3)} vs ${haut.toFixed(3)}`,
	);
});

test("fatigue : un joueur vide parcourt moins de terrain que le meme joueur frais", () => {
	const frais = sprint(100);
	const vide = sprint(8);
	assert.ok(
		frais > 1,
		`temoin de mesure : le joueur frais ne parcourt que ${frais.toFixed(2)} m`,
	);
	assert.ok(
		vide < frais * 0.95,
		`aucune consommation : ${vide.toFixed(2)} m contre ${frais.toFixed(2)} m`,
	);
});

/**
 * La fatigue doit rendre moins EFFICACE, pas seulement moins rapide. Sans ce
 * terme, une equipe fatiguee ne faisait que ralentir son jeu vers le cercle et
 * se refugiait sur le tir exterieur : mesure du 26/09, a `endu` 20 elle prenait
 * plus de trois points et les mettait mieux qu'a `endu` 90, donc marquait plus
 * de points. Ralentir sans perdre d'adresse etait un gain.
 */
test("fatigue : un tireur vide est moins admissible, et toujours dans la meme forme convexe", () => {
	const attrs = {
		...emptyAttributes(),
		midShooting: 60,
		threeShooting: 60,
		insideShooting: 60,
		freeThrow: 60,
	};
	const at = (stamina: number) =>
		shotMakeProbability("midRange", attrs, 5.2, 0, stamina, NBA_CONFIG);
	const loss = (from: number) => at(from) - at(from - 10);
	assert.ok(at(100) > at(50), "la fatigue ne change pas la probabilite de tir");
	assert.ok(Math.abs(at(100) - at(0) - FATIGUE_SHOOT_PENALTY) < 1e-12);
	assert.ok(
		loss(95) < loss(55) && loss(55) < loss(15),
		`courbe non convexe : ${loss(95)} / ${loss(55)} / ${loss(15)}`,
	);
	// Lancers francs soumis a la meme regle (un tireur fatigue ne devient pas
	// subitement precis).
	assert.ok(freeThrowProbability(attrs, 100) > freeThrowProbability(attrs, 5));
	// Une stamina absente (vue de test, adaptateur) doit rester fraiche, jamais NaN.
	assert.ok(Number.isFinite(at(Number.NaN)));
});

const game = (index: number) => {
	const { home, away } = syntheticTeams(7, 60);
	const sim = new MatchSimulation({
		seed: `zengm2d:stamina:${index}`,
		home,
		away,
		recordTrajectory: "none",
	});
	sim.run();
	return sim.players
		.filter((p) => p.team === 0)
		.sort((a, b) => b.secondsPlayed - a.secondsPlayed);
};

test("fatigue : le gros rouleau se vide, le banc recuperre, jamais hors de [0..100]", () => {
	const five = game(0);
	const workhorse = five[0];
	const bench = five[five.length - 1];
	assert.ok(
		workhorse.secondsPlayed / 60 > 30,
		`temps de jeu inattendu : ${(workhorse.secondsPlayed / 60).toFixed(1)} min`,
	);
	assert.ok(
		workhorse.staminaNow < 60,
		`le titulaire a 30+ min finit a ${workhorse.staminaNow.toFixed(1)}`,
	);
	assert.ok(
		bench.secondsPlayed / 60 < 15,
		`le dernier sortant joue ${(bench.secondsPlayed / 60).toFixed(1)} min`,
	);
	assert.ok(
		bench.staminaNow > 90,
		`le banc finit a ${bench.staminaNow.toFixed(1)} (pas de recuperation ?)`,
	);
	for (const p of five) {
		assert.ok(
			p.staminaNow >= 0 && p.staminaNow <= 100,
			`stamina hors intervalle : ${p.staminaNow}`,
		);
	}
});

test("fatigue : le solde reste coerent d'un match a l'autre a graine egale", () => {
	const a = game(3)
		.map((p) => p.staminaNow.toFixed(6))
		.join(",");
	const b = game(3)
		.map((p) => p.staminaNow.toFixed(6))
		.join(",");
	assert.equal(a, b, "deux simulations identiques divergent sur la stamina");
});
