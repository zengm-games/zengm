import { test } from "node:test";
import assert from "node:assert/strict";
import { auditAnimation, type AnimationSample } from "../src/animationAudit.ts";

/**
 * Ces cas sont synthetiques et volontairement minimalites : ce qu'on verifie est
 * le DECLANCHEUR des clauses, pas le rendu. Sans eux, corriger `feetFrozen`
 * equivaudrait a regler un seuil au juger pour obtenir du vert.
 */

const sample = (
	over: Partial<AnimationSample> & { tick: number },
): AnimationSample => ({
	speed: 0,
	stride: 0,
	footFront: 0,
	heading: 0,
	lean: 0,
	footL: 0,
	spriteHeading: 0,
	spriteX: 0,
	stretch: 1,
	vector: true,
	hasBall: false,
	ballZ: 0,
	...over,
});

const series = (
	pid: number,
	samples: AnimationSample[],
): Map<number, AnimationSample[]> => new Map([[pid, samples]]);

test("audit : un joueur qui court avec les appuis figes est signale", () => {
	// Le defaut reel, celui que la clause doit continuer a voir.
	const running = [0, 1, 2, 3, 4].map((i) =>
		sample({ tick: 60 + i, speed: 4.2, footFront: 12 }),
	);
	const audit = auditAnimation(series(1, running));
	assert.equal(
		audit.feetFrozen,
		1,
		"un coureur a appuis immobiles doit etre signale",
	);
	assert.equal(audit.feetJudgedPlayers, 1);
});

test("audit : un coureur normal nest jamais signale", () => {
	const running = [0, 1, 2, 3, 4].map((i) =>
		sample({
			tick: 60 + i,
			speed: 4.2,
			stride: (i * 0.21) % 1,
			footFront: 12 + Math.sin(i) * 6,
		}),
	);
	const audit = auditAnimation(series(1, running));
	assert.equal(audit.feetFrozen, 0);
	assert.ok(
		audit.animatedPlayers === 1,
		`joueur anime non compte : ${audit.animatedPlayers}`,
	);
});

test("audit : une saillance isolee au-dessus du seuil ne juge pas le rampeur", () => {
	// Le faux positif corrige : deux secondes a trainer (0,2 m/s) + UN echantillon
	// a 1,2 m/s. L'appui ne parcourt rien, et ce n'est pas un joueur qui glisse.
	const creep = Array.from({ length: 40 }, (_, i) =>
		sample({ tick: 600 + i, speed: i === 20 ? 1.2 : 0.2, footFront: 8 }),
	);
	const audit = auditAnimation(series(1, creep));
	assert.equal(
		audit.feetFrozen,
		0,
		"un rampeur a une saillance n'est pas un patineur",
	);
	assert.equal(audit.feetJudgedPlayers, 0, "il ne devrait meme pas etre juge");
});

test("audit : la marche lente avec petits appuis reste jugeable et propre", () => {
	// Deux echantillons en course, appuis qui bougent de 3 px : juge, non signale.
	const walk = [0, 1, 2].map((i) =>
		sample({ tick: 900 + i, speed: 1.4, footFront: 20 + i * 3 }),
	);
	const audit = auditAnimation(series(1, walk));
	assert.equal(audit.feetJudgedPlayers, 1);
	assert.equal(audit.feetFrozen, 0);
});

test("audit : une fenetre trop courte ne produit aucun jugement", () => {
	const audit = auditAnimation(
		series(1, [sample({ tick: 10, speed: 5, footFront: 3 })]),
	);
	assert.equal(audit.feetFrozen, 0);
	assert.equal(audit.feetJudgedPlayers, 0);
	assert.equal(audit.cyclesSeen, 0);
});

test("audit : la rotation de cap se mesure en temps de jeu, pas en images", () => {
	// 90 degres en 0,3 s de jeu = 300 degres/s de jeu, legitime ; la meme
	// variation en 1 tick (0,0167 s) donnerait 5 400 degres/s, un teleporte.
	const smooth = [
		sample({ tick: 600, spriteHeading: 0 }),
		sample({ tick: 618, spriteHeading: Math.PI / 2 }),
	];
	assert.ok(
		auditAnimation(series(1, smooth)).maxTurnRateDegreesPerGameSecond < 400,
	);
	const teleport = [
		sample({ tick: 600, spriteHeading: 0 }),
		sample({ tick: 601, spriteHeading: Math.PI / 2 }),
	];
	assert.ok(
		auditAnimation(series(1, teleport)).maxTurnRateDegreesPerGameSecond > 4000,
	);
});

test("audit : une pose non appliquee au sprite est signalee, un sprite riche ne l'est pas", () => {
	const desync = [
		sample({ tick: 1, heading: 0, spriteHeading: 1.2 }),
		sample({ tick: 2, heading: 0, spriteHeading: 1.2 }),
	];
	assert.ok(auditAnimation(series(1, desync)).poseNotApplied > 0);
	const richTexture = [
		sample({ tick: 1, heading: 0, spriteHeading: 1.2, vector: false }),
		sample({ tick: 2, heading: 0, spriteHeading: 1.2, vector: false }),
	];
	assert.equal(auditAnimation(series(1, richTexture)).poseNotApplied, 0);
});

test("audit : la foulee ne doit pas avancer quand le joueur est plante", () => {
	const stopped = [0, 1, 2, 3].map((i) =>
		sample({ tick: 60 * i, speed: 0.1, stride: i * 0.25 }),
	);
	assert.ok(auditAnimation(series(1, stopped)).strideWhileStopped > 0.2);
});

test("audit : les valeurs non finies sont comptees, pas masquees", () => {
	const broken = [
		sample({ tick: 1, speed: Number.NaN }),
		sample({ tick: 2, speed: 3, footFront: Number.POSITIVE_INFINITY }),
	];
	assert.ok(auditAnimation(series(1, broken)).nonFinite > 0);
});
