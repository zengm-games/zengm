import { test } from "node:test";
import assert from "node:assert/strict";
import { createEmptyPlayerStats } from "../src/boxscore.ts";
import {
	ARRIVAL_MIN_SPEED_MPS,
	ARRIVE_RADIUS_M,
	MAX_SEPARATION_STEP,
	MIN_BODY_DISTANCE,
	separateBodies,
	steerPlayer,
} from "../src/physics.ts";
import {
	emptyAttributes,
	maxPlayerAcceleration,
	maxPlayerSpeed,
} from "../src/attributes.ts";
import { NBA_CONFIG } from "../src/sportConfig.ts";
import type { SimPlayer } from "../src/types.ts";

/**
 * La physique ne produit aucun effet visible dans la boite de stats : ce qu'elle
 * engage est la plausibilite des appuis. Les seuils verifies ici viennent de la
 * comparaison sur trajectoire reelle (`reports/kinematique-reelle-vs-moteur.md`) :
 * avant ces regles, le moteur demeurait a 11,5 rad/s de demi-tour au p99 (reel
 * 5,1) et inventait une vitesse de 9,99 m/s la ou `maxPlayerSpeed` borne a 8.
 */

const player = (over: Partial<SimPlayer> & { pid: number }): SimPlayer => {
	const attrs = { ...emptyAttributes(), speed: 80, jumping: 80 };
	return {
		team: 0,
		idx: 0,
		name: `Joueur ${over.pid}`,
		pos: "F",
		jersey: over.pid,
		attrs,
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
		staminaNow: 100,
		stat: createEmptyPlayerStats(),
		targetX: 0,
		targetY: 0,
		role: "starter",
		state: "SPOT",
		rotationTarget: 0,
		...over,
	};
};

const DT = 1 / NBA_CONFIG.ticksPerSecond;

/** Vitesse maximale autorisee a `rest` metre de la cible (frein + plancher). */
const speedCapAt = (p: SimPlayer, rest: number): number =>
	Math.max(
		ARRIVAL_MIN_SPEED_MPS,
		Math.min(
			maxPlayerSpeed(p.attrs),
			Math.sqrt(2 * maxPlayerAcceleration(p.attrs) * rest),
		),
	);

const run = (
	p: SimPlayer,
	ticks: number,
): { peakSpeed: number; capBroken: number } => {
	let peakSpeed = 0;
	let capBroken = 0;
	for (let i = 0; i < ticks; i++) {
		const rest = Math.hypot(p.targetX - p.x, p.targetY - p.y);
		steerPlayer(p, DT, NBA_CONFIG);
		const speed = Math.hypot(p.vx, p.vy);
		peakSpeed = Math.max(peakSpeed, speed);
		// Marge de 0,35 m/s : l'inertie du tick et le frottement font que le
		// plafond n'est pas atteint exactement.
		if (speed > speedCapAt(p, rest) + 0.35) {
			capBroken++;
		}
	}
	return { peakSpeed, capBroken };
};

test("physique : le joueur freine avant sa cible au lieu d'y debouler", () => {
	const p = player({ pid: 1, x: 6, y: 7.6, targetX: 20, targetY: 7.6 });
	let reversals = 0;
	let previousSign = 0;
	// 7 s : depuis 1.14.0 la vitesse d'approche est plafonnee par une
	// deceleration confortable (1,2 m/s^2) et non plus par l'acceleration
	// maximale du joueur — le freinage commence plus tot, l'arrivee est plus
	// douce et plus lente (vitesse mediane reelle 1,42 m/s au lieu de 1,88).
	for (let i = 0; i < 420; i++) {
		steerPlayer(p, DT, NBA_CONFIG);
		const sign = Math.sign(p.vy);
		if (sign !== 0 && previousSign !== 0 && sign !== previousSign) {
			reversals++;
		}
		if (sign !== 0) {
			previousSign = sign;
		}
	}
	// En 7 s il atteint sa cible et il ne s'y installe pas en aller-retour :
	// c'etait exactement le defaut mesure (demi-tour au p99 a 11,5 rad/s contre
	// 5,1 sur trajectoire reelle).
	const rest = Math.hypot(p.targetX - p.x, p.targetY - p.y);
	assert.ok(rest < 0.6, `reste a ${rest.toFixed(2)} m de sa cible apres 7 s`);
	assert.ok(reversals <= 1, `${reversals} demi-tours sur la meme trajectoire`);
});

test("physique : la vitesse ne depasse jamais ce que le freinage permet", () => {
	const p = player({
		pid: 2,
		x: 4,
		y: 3,
		targetX: 24,
		targetY: 12,
		vy: maxPlayerSpeed(emptyAttributes()),
	});
	const r = run(p, 180);
	assert.equal(
		r.capBroken,
		0,
		`${r.capBroken} ticks au-dessus du plafond de freinage`,
	);
});

test("physique : un joueur deja lance decelere sans traverser sa cible", () => {
	const p = player({
		pid: 3,
		x: 10,
		y: 7.6,
		targetX: 12,
		targetY: 7.6,
		vx: maxPlayerSpeed(emptyAttributes()) * 0.9,
	});
	let maxCross = 0;
	for (let i = 0; i < 120; i++) {
		steerPlayer(p, DT, NBA_CONFIG);
		maxCross = Math.max(maxCross, p.x - p.targetX);
	}
	assert.ok(
		maxCross < ARRIVE_RADIUS_M + 0.2,
		`traverse la cible de ${maxCross.toFixed(3)} m — demi-tour invente a l'arrivee`,
	);
});

test("physique : la separation des corps est un pas, pas un teleport", () => {
	const a = player({ pid: 4, x: 10, y: 7.6 });
	const b = player({ pid: 5, x: 10.2, y: 7.6, team: 1 });
	const before = Math.hypot(b.x - a.x, b.y - a.y);
	separateBodies([a, b]);
	const moved = Math.hypot(b.x - a.x, b.y - a.y) - before;
	assert.ok(
		moved <= 2 * MAX_SEPARATION_STEP + 1e-9,
		`ecartees de ${moved.toFixed(3)} m en un tick (${before.toFixed(2)} -> ${(before + moved).toFixed(2)})`,
	);
	// Et elles finissent par se separer vraiment.
	for (let i = 0; i < 60; i++) {
		separateBodies([a, b]);
	}
	assert.ok(
		Math.hypot(b.x - a.x, b.y - a.y) >= MIN_BODY_DISTANCE - 1e-6,
		"deux corps restent superposes au bout d'une seconde",
	);
});
