/**
 * Modele physique simplifie (spec section 6).
 * Volontairement simple : la credibilite visee est visuelle et statistique.
 */
import {
	fatigueDepletion,
	maxPlayerAcceleration,
	maxPlayerSpeed,
} from "./attributes.ts";
import { clampPosition } from "./court.ts";
import type { SportConfig } from "./sportConfig.ts";
import type { SimPlayer } from "./types.ts";

/**
 * Frottement applique a la vitesse, par tick.
 *
 * En 1.3.0 ce frottement etait 0,97 et plafonnait la vitesse utile a
 * `aMax * dt * k / (1 - k)` (~4,3 m/s pour un athlete a 8 m/s^2), alors que
 * `maxPlayerSpeed` (spec 6.1) promettait jusqu'a 8 m/s : p99 mesure 3,87 m/s
 * contre 4,93 reels et max 3,97 contre 5,53. Depuis 1.14.0 le frottement est
 * 0,985 et le bareme `speed` a ete resserre a 4,0-5,9 m/s (attributes.ts) :
 * p99 4,90 et max 5,19 mesures. Relacher davantage (0,99) avec l'ancien bareme
 * portait le p99 a 6,66 m/s et l'acceleration p90 a 3,37 (reel 1,72).
 */
export const PLAYER_VELOCITY_DAMPING = 0.985;
export const GRAVITY = 9.81;
export const FLOOR_RESTITUTION = 0.75;
export const FLOOR_TANGENTIAL_LOSS = 0.18;
export const MIN_BODY_DISTANCE = 0.6;

/** Rattrapage de chevauchement par tick (m) : 1,2 m/s au pas de 60 Hz. */
export const MAX_SEPARATION_STEP = 0.02;

/**
 * Part d'acceleration maximale perdue a plat (stamina 0). La fatigue ne touche
 * **que** ce terme cote mouvement, et c'est un choix mesure : la vitesse de
 * pointe n'est pas bornee par `maxPlayerSpeed` mais par `aMax * dt * k / (1 - k)`
 * (voir le commentaire de `PLAYER_VELOCITY_DAMPING`), donc decrire une fatigue
 * qui mutilerait `maxPlayerSpeed` ne changerait rien — mesure du 26/09 : vitesse
 * max observee 4,79 m/s pour un plafond a 6,94.
 *
 * Deuxieme effet de bord du meme fait : la vitesse mediane (1,16 m/s) est collee
 * au plancher d'arrivee `ARRIVAL_MIN_SPEED_MPS` (0,30 depuis 1.14.0), donc la
 * fatigue ne mord que sur les deplacements soutenus, pas sur le jeu de pieds.
 * C'est le comportement voulu — un joueur vide change d'appuis, il ne marche pas
 * plus lentement. La forme de la courbe est dans `attributes.FATIGUE_CURVATURE`.
 */
export const FATIGUE_ACCEL_PENALTY = 0.55;

/** Multiplicateur [1 - penalty .. 1] applique a l'acceleration. */
export const fatigueMultiplier = (staminaNow: number): number =>
	1 - FATIGUE_ACCEL_PENALTY * fatigueDepletion(staminaNow);

/**
 * Plancher de la vitesse d'approche (m/s). En 1.3.0 il fallait 1,2 m/s pour que
 * la vitesse mediane atteigne 1,42 (le mouvement n'etait que du sur-place
 * oscillant). Avec l'espacement elargi et les changements de spot, la vitesse
 * mediane etait montee a 2,38 m/s : le plancher est redescendu a 0,30 pour
 * laisser le joueur s'arreter a sa place (vitesse mediane 1,65 m/s, reel 1,42).
 */
export const ARRIVAL_MIN_SPEED_MPS = 0.3;

/**
 * Deceleration d'approche (m/s^2) utilisee pour plafonner la vitesse a mesure
 * qu'on approche la cible. Le plafond precedent utilisait l'acceleration MAXIMALE
 * du joueur (`sqrt(2 * aMax * d)` = 2,7 m/s a 1 m, 3,8 a 2 m) : le joueur
 * foncait sur son spot puis freinait au dernier tick, ce qui remplissait la
 * distribution la ou le reel a son median (1,42 m/s) et la vidait entre 1 et
 * 2 m/s. Une deceleration confortable de 1,2 m/s^2 donne 1,55 m/s a 1 m et
 * 2,2 a 2 m — l'allure d'un joueur qui rejoint sa place, pas d'un sprint.
 */
export const ARRIVAL_COMFORT_DECEL_MPS2 = 1.2;

/**
 * Rayon d'arrivee (m) sous lequel on freine au lieu de pousser. Mesure : le
 * porter a 0,10 puis 0,18 m coutait 11 et 21 % de vitesse mediane (1,06 -> 0,94 ->
 * 0,84 m/s) et 4 % de distance parcourue par minute — un joueur qui s'arrete net
 * a 18 cm de sa place est un joueur fige a l'ecran.
 */
export const ARRIVE_RADIUS_M = 0.05;

/**
 * Integre un joueur vers sa cible : acceleration bornee par les attributs,
 * frottement, vitesse max, bornage au terrain. Deterministe (pas d'aleatoire).
 */
export const steerPlayer = (
	p: SimPlayer,
	dt: number,
	cfg: SportConfig,
): void => {
	const dx = p.targetX - p.x;
	const dy = p.targetY - p.y;
	const dist = Math.hypot(dx, dy);
	const aMaxBase =
		maxPlayerAcceleration(p.attrs) * fatigueMultiplier(p.staminaNow);
	// Ajustement de proximite : pres de sa cible, un joueur change d'appuis, il
	// ne claque pas une acceleration maximale a chaque correction de 5 cm. Le
	// plafond evite les a-coups du jeu de pieds (p95 7 m/s2 -> 1,7) sans brider
	// les courses : au-dela de ~1 m, l'acceleration nominale s'applique.
	const aMax = Math.min(aMaxBase, 1.5 + 6 * dist);
	const vMax = maxPlayerSpeed(p.attrs);

	if (dist > ARRIVE_RADIUS_M) {
		// Frein avant l'arrivee : la vitesse limite est celle qui permet de
		// s'arreter pile sur la cible. Sans ce plafond, le joueur arrive a pleine
		// vitesse sur son point, le depasse, puis fait demi-tour — la mesure
		// cinematique donnait un demi-tour a 11 rad/s (reel : 5,1) et une
		// deceleration a 7,5 m/s2 (reel : 4,0), c'est-a-dire des appuis impossibles.
		const arriveSpeed = Math.max(
			ARRIVAL_MIN_SPEED_MPS,
			Math.min(
				vMax,
				Math.sqrt(2 * ARRIVAL_COMFORT_DECEL_MPS2 * dist),
				Math.sqrt(2 * aMax * dist),
			),
		);
		const desiredVx = (dx / dist) * arriveSpeed;
		const desiredVy = (dy / dist) * arriveSpeed;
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

	p.vx *= PLAYER_VELOCITY_DAMPING;
	p.vy *= PLAYER_VELOCITY_DAMPING;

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
 *
 * Le recouvrement est rattrape par pas borne, pas d'un coup. Un teleport de
 * position est une vitesse inventee : la mesure cinematique lisait 9,99 m/s de
 * pointe alors que `maxPlayerSpeed` borne a 8, — l'empreinte d'un ecartement
 * instantane de 0,3 m en un tick, et a l'oeil un joueur qui traverse le terrain
 * sans courir.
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
			const push = Math.min((MIN_BODY_DISTANCE - d) / 2, MAX_SEPARATION_STEP);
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

export const stepProjectile = (
	b: Projectile,
	dt: number,
): { bounced: boolean; landed: boolean } => {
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
