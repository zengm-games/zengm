/**
 * Modele physique simplifie (spec section 6).
 * Volontairement simple : la credibilite visee est visuelle et statistique.
 */
import { maxPlayerAcceleration, maxPlayerSpeed } from "./attributes.ts";
import { clampPosition } from "./court.ts";
import type { SportConfig } from "./sportConfig.ts";
import type { SimPlayer } from "./types.ts";

export const GRAVITY = 9.81;
export const FLOOR_RESTITUTION = 0.75;
export const FLOOR_TANGENTIAL_LOSS = 0.18;
export const MIN_BODY_DISTANCE = 0.6;

/**
 * Integre un joueur vers sa cible : acceleration bornee par les attributs,
 * frottement, vitesse max, bornage au terrain. Deterministe (pas d'aleatoire).
 */
export const steerPlayer = (p: SimPlayer, dt: number, cfg: SportConfig): void => {
	const dx = p.targetX - p.x;
	const dy = p.targetY - p.y;
	const dist = Math.hypot(dx, dy);
	const aMax = maxPlayerAcceleration(p.attrs);
	const vMax = maxPlayerSpeed(p.attrs);

	if (dist > 0.05) {
		const desiredVx = (dx / dist) * vMax;
		const desiredVy = (dy / dist) * vMax;
		let ax = (desiredVx - p.vx) / dt;
		let ay = (desiredVy - p.vy) / dt;
		const aMag = Math.hypot(ax, ay);
		if (aMag > aMax) {
			ax = (ax / aMag) * aMax;
			ay = (ay / aMag) * aMax;
		}
		p.vx += ax * dt;
		p.vy += ay * dt;
	} else {
		p.vx *= 0.9;
		p.vy *= 0.9;
	}

	p.vx *= 0.97;
	p.vy *= 0.97;

	const speed = Math.hypot(p.vx, p.vy);
	if (speed > vMax) {
		p.vx = (p.vx / speed) * vMax;
		p.vy = (p.vy / speed) * vMax;
	}

	p.x += p.vx * dt;
	p.y += p.vy * dt;

	const clamped = clampPosition(p.x, p.y, cfg);
	if (clamped.x !== p.x) {
		p.vx *= -0.2;
	}
	if (clamped.y !== p.y) {
		p.vy *= -0.2;
	}
	p.x = clamped.x;
	p.y = clamped.y;
};

/**
 * Separation des corps : ordre fixe par (team, pid) pour rester deterministe.
 */
export const separateBodies = (players: SimPlayer[]): void => {
	for (let i = 0; i < players.length; i++) {
		for (let j = i + 1; j < players.length; j++) {
			const a = players[i];
			const b = players[j];
			const dx = b.x - a.x;
			const dy = b.y - a.y;
			const d2 = dx * dx + dy * dy;
			if (d2 > MIN_BODY_DISTANCE * MIN_BODY_DISTANCE || d2 === 0) {
				if (d2 === 0) {
					// Coincidence exacte : decalage deterministe.
					a.x -= 0.01;
					b.x += 0.01;
				}
				continue;
			}
			const d = Math.sqrt(d2);
			const push = (MIN_BODY_DISTANCE - d) / 2;
			const ux = dx / d;
			const uy = dy / d;
			a.x -= ux * push;
			a.y -= uy * push;
			b.x += ux * push;
			b.y += uy * push;
		}
	}
};

export type Projectile = {
	x: number;
	y: number;
	z: number;
	vx: number;
	vy: number;
	vz: number;
};

/**
 * Vitesse initiale pour atteindre `to` en `flightTime` secondes, en respectant
 * une gravite constante (resolution balistique exacte).
 */
export const solveBallisticVelocity = (
	from: { x: number; y: number; z: number },
	to: { x: number; y: number; z: number },
	flightTime: number,
	gravity = GRAVITY,
): { vx: number; vy: number; vz: number } => {
	const t = Math.max(0.05, flightTime);
	return {
		vx: (to.x - from.x) / t,
		vy: (to.y - from.y) / t,
		vz: (to.z - from.z) / t + 0.5 * gravity * t,
	};
};

export const stepProjectile = (b: Projectile, dt: number): { bounced: boolean; landed: boolean } => {
	b.vz -= GRAVITY * dt;
	b.x += b.vx * dt;
	b.y += b.vy * dt;
	b.z += b.vz * dt;
	let bounced = false;
	let landed = false;
	if (b.z <= 0) {
		b.z = 0;
		if (Math.abs(b.vz) > 0.6) {
			b.vz = -b.vz * FLOOR_RESTITUTION;
			b.vx *= 1 - FLOOR_TANGENTIAL_LOSS;
			b.vy *= 1 - FLOOR_TANGENTIAL_LOSS;
			bounced = true;
		} else {
			b.vz = 0;
			landed = true;
		}
	}
	return { bounced, landed };
};

/** Temps de vol plausible d'un tir en fonction de la distance. */
export const shotFlightTime = (distance: number): number =>
	Math.min(1.8, Math.max(0.55, 0.45 + distance * 0.075));

/** Temps de vol d'une passe. */
export const passFlightTime = (distance: number): number =>
	Math.min(1.2, Math.max(0.12, distance / 16));
