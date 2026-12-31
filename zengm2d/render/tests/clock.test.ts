/**
 * Tests de l'horloge de lecture partagee (Canvas + PixiJS).
 *
 * Le defaut corrige : un rendu cale sur `speed * ticksPerSecond` atteint le
 * plafond du play-by-play en une ou deux images puis reste **fige** jusqu'a
 * l'arret suivant (~85 % du temps mesure au reglage par defaut). L'horloge doit
 * donc suivre le rythme reel du play-by-play et, quand le plafond est atteint,
 * ralentir sans jamais s'arreter.
 */
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { PlaybackClock } from "../src/clock.ts";

const FRAME_MS = 1000 / 60;

/** Simule un pas de temps de `count` images en retournant la suite des ticks. */
const frames = (
	clock: PlaybackClock,
	count: number,
	maxTick = Number.MAX_SAFE_INTEGER,
) => {
	const ticks: number[] = [];
	for (let i = 0; i < count; i++) {
		ticks.push(clock.step(FRAME_MS, maxTick).tick);
	}
	return ticks;
};

test("lecture libre : le curseur avance a speed * ticksPerSecond", () => {
	const clock = new PlaybackClock({ ticksPerSecond: 60, speed: 2 });
	const step = clock.step(1000);
	assert.equal(step.tick, 120);
	assert.equal(step.pinned, false);
	assert.equal(step.seek, false);
});

test("lecture libre : bornee par la fin du match", () => {
	const clock = new PlaybackClock({ ticksPerSecond: 60, speed: 16 });
	assert.equal(clock.step(1000, 600).tick, 600);
});

test("rythme mesure : le curseur suit le play-by-play, pas la vitesse demandee", () => {
	const clock = new PlaybackClock({ ticksPerSecond: 60, speed: 4, pace: 240 });
	clock.setTargetTick(0);
	let pbp = 0;
	for (let i = 0; i < 60; i++) {
		// Le play-by-play avance de 4 ticks par image, soit 240 ticks/s murales
		// (contre 4 x 60 = 2400 ticks/s si on le calait sur `speed`).
		pbp += 4;
		clock.setTargetTick(pbp);
		clock.step(FRAME_MS);
	}
	assert.ok(Math.abs(clock.cursor - 240) <= 1, `curseur : ${clock.cursor}`);
	assert.ok(
		Math.abs(clock.cursor - pbp) <= 1,
		"le curseur ne suit pas le play-by-play",
	);
});

test("rythme mesure : le rattrapage est progressif (pas de rafale)", () => {
	const clock = new PlaybackClock({ ticksPerSecond: 60, pace: 240 });
	clock.setTargetTick(600);
	// Une seule image ne doit pas bondir a 6x : la vitesse converge vers un
	// plafond bas (1,6x) et le curseur rattrape ensuite sans a-coup.
	const first = clock.step(FRAME_MS, 100000);
	assert.ok(first.tick <= 6, `premiere image : ${first.tick} ticks`);
	assert.equal(first.pinned, false);
	const ticks = frames(clock, 300);
	const deltas = ticks.map(
		(tick, index) => tick - (index === 0 ? first.tick : ticks[index - 1]!),
	);
	assert.ok(
		Math.max(...deltas) <= 7,
		`rafale detectee : ${Math.max(...deltas).toFixed(2)} ticks/image`,
	);
	// Le retard est bien resorbe, et l'avance reste bornee par maxLeadSeconds
	// (15 s de jeu) meme sans nouvel arret du play-by-play.
	assert.ok(clock.cursor >= 600, `curseur ${clock.cursor}`);
	assert.ok(clock.cursor <= 600 + 15 * 60 + 7);
});

test("rythme mesure : des arrets irreguliers ne produisent pas de rafale", () => {
	const clock = new PlaybackClock({ ticksPerSecond: 60, pace: 240 });
	clock.setTargetTick(0);
	const rnd = (() => {
		let seed = 42;
		return () => {
			seed = (seed * 1664525 + 1013904223) >>> 0;
			return seed / 4294967296;
		};
	})();
	let target = 0;
	let nextStop = 0;
	let previous = 0;
	let maxDelta = 0;
	for (let frame = 0; frame < 1200; frame++) {
		const wall = frame * FRAME_MS;
		if (wall >= nextStop) {
			const interval = 850 + rnd() * 500;
			const jump = Math.round((240 * interval * (0.65 + 0.7 * rnd())) / 1000);
			target += jump;
			clock.setTargetTick(target);
			nextStop = wall + interval;
		}
		const tick = clock.step(FRAME_MS).tick;
		if (frame > 2) {
			maxDelta = Math.max(maxDelta, tick - previous);
		}
		previous = tick;
	}
	assert.ok(maxDelta <= 7, `saut max ${maxDelta.toFixed(2)} ticks/image`);
});

test("entre deux plays, le curseur garde le rythme nominal (jamais ralenti)", () => {
	const clock = new PlaybackClock({ ticksPerSecond: 60, pace: 240 });
	clock.setTargetTick(0);
	let pbp = 0;
	for (let i = 0; i < 60; i++) {
		pbp += 4;
		clock.setTargetTick(pbp);
		clock.step(FRAME_MS);
	}
	const aligned = clock.cursor;

	// Le prochain evenement texte est 20 s de jeu plus loin (arret long du
	// play-by-play) : le curseur doit continuer a 240 ticks/s, sans ralentir
	// ni s'epingler. C'est l'app qui planifie le play suivant en temps de jeu.
	const ticks = frames(clock, 120);
	const deltas = ticks.map(
		(tick, index) => tick - (index === 0 ? aligned : ticks[index - 1]!),
	);
	assert.ok(
		deltas.every((delta) => delta >= 0),
		"le curseur recule",
	);
	assert.ok(
		deltas.every((delta) => Math.abs(delta - 4) < 0.01),
		`ralentissement entre deux plays : ${deltas.slice(0, 5).join(",")}`,
	);
	assert.ok(
		clock.cursor > aligned + 470,
		`curseur trop lent : ${clock.cursor - aligned}`,
	);
	assert.equal(clock.pinnedMs, 0);
});

test("un retard sur le dernier play est rattrape sans depasser 1,6x", () => {
	const clock = new PlaybackClock({ ticksPerSecond: 60, pace: 240 });
	clock.setTargetTick(600);
	const first = clock.step(FRAME_MS, 100000);
	assert.ok(first.tick <= 6, `premiere image : ${first.tick} ticks`);
	const ticks = frames(clock, 120);
	const deltas = ticks.map(
		(tick, index) => tick - (index === 0 ? first.tick : ticks[index - 1]!),
	);
	assert.ok(
		Math.max(...deltas) <= 6.5,
		`rafale detectee : ${Math.max(...deltas).toFixed(2)} ticks/image`,
	);
	assert.ok(clock.cursor >= 600, `retard non resorbe : ${clock.cursor}`);
});

test("un arret suivant relance le rendu au rythme plein", () => {
	const clock = new PlaybackClock({ ticksPerSecond: 60, pace: 240 });
	clock.setTargetTick(0);
	frames(clock, 60);
	const before = clock.cursor;
	// Arret long puis nouvel arret du play-by-play 8 s de jeu plus loin.
	frames(clock, 120);
	clock.setTargetTick(before + 8 * 60);
	const ticks = frames(clock, 30);
	const last = ticks.at(-1)!;
	assert.ok(last > before, "le rendu ne repart pas");
	assert.ok(
		last - before > 30 * 2,
		`rythme de reprise trop lent : ${last - before}`,
	);
});

test("les sauts repositionnent le curseur (avance rapide, rembobinage)", () => {
	const clock = new PlaybackClock({ ticksPerSecond: 60, pace: 240 });
	clock.seek(3000);
	assert.equal(clock.cursor, 3000);
	// Retour en arriere de plus de 20 s de jeu : repositionnement immediat.
	assert.equal(clock.setTargetTick(1200), true);
	assert.equal(clock.cursor, 1200);
	// Petit pas en avant : simple rattrapage, sans repositionnement.
	assert.equal(clock.setTargetTick(1300), false);
	assert.equal(clock.cursor, 1200);
});

test("setPace(null) retablit la lecture libre calibree sur speed", () => {
	const clock = new PlaybackClock({ ticksPerSecond: 60, speed: 1, pace: 240 });
	assert.equal(clock.step(1000).tick, 240);
	clock.setPace(null);
	assert.equal(clock.step(1000).tick, 240 + 60);
	clock.setPace(0);
	assert.equal(clock.step(1000).tick, 240 + 120);
});

test("setSpeed borne la vitesse de lecture libre", () => {
	const clock = new PlaybackClock({ ticksPerSecond: 60 });
	clock.setSpeed(100);
	assert.equal(clock.step(1000).tick, 16 * 60);
	clock.setSpeed(0);
	assert.equal(clock.step(1000).tick, 16 * 60 + 0.25 * 60);
});
