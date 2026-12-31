/**
 * Mapping des ratings ZenGM -> attributs moteur (spec section 12.2).
 *
 * Les ratings ZenGM sont stockes dans un tableau de 15 nombres, dans cet ordre
 * exact (source : src/common/constants.basketball.ts) :
 *   hgt, stre, spd, jmp, endu, ins, dnk, ft, fg, tp, oiq, diq, drb, pss, reb
 */
import type { SportConfig } from "./sportConfig.ts";

export const ZENGM_RATINGS_ORDER = [
	"hgt",
	"stre",
	"spd",
	"jmp",
	"endu",
	"ins",
	"dnk",
	"ft",
	"fg",
	"tp",
	"oiq",
	"diq",
	"drb",
	"pss",
	"reb",
];

export type EngineAttributes = {
	height: number;
	speed: number;
	jumping: number;
	endurance: number;
	insideShooting: number;
	freeThrow: number;
	midShooting: number;
	threeShooting: number;
	offenseIQ: number;
	defenseIQ: number;
	rebounding: number;
	passing: number;
	/** Maniement de balle (dribble, creation d'espace) <- drb + vitesse. */
	ballHandling: number;
	defense: number;
	blocking: number;
	stealing: number;
	fouling: number;
};

const DEFAULT_RATING = 50;

const at = (ratings: number[], index: number): number => {
	const value = ratings[index];
	if (typeof value !== "number" || !Number.isFinite(value)) {
		return DEFAULT_RATING;
	}
	return Math.min(100, Math.max(0, value));
};

const clamp100 = (value: number): number => Math.min(100, Math.max(0, value));

/**
 * Derive les attributs moteur. Les formules sont volontairement simples et
 * documentees : elles doivent rester comprehensibles pour le tuning.
 *
 * - speed       : vitesse de deplacement      <- spd
 * - jumping     : ballon capte / conteste     <- jmp
 * - insideShooting : finition pres du cercle  <- 0.5*ins + 0.35*dnk + 0.15*fg
 * - midShooting : tir a mi-distance           <- 0.7*fg + 0.3*ins
 * - threeShooting : tir a 3 points            <- tp
 * - freeThrow   : lancers francs              <- ft
 * - defense     : defense individuelle        <- 0.6*diq + 0.4*drb
 * - blocking    : contres                     <- 0.5*jmp + 0.3*diq + 0.2*hgt
 * - stealing    : interceptions              <- 0.5*diq + 0.3*spd + 0.2*drb
 * - rebounding  : rebonds                     <- 0.6*reb + 0.2*stre + 0.2*jmp
 * - fouling     : tendance a faire faute      <- 100 - 0.6*diq - 0.4*stre
 * - offenseIQ   : qualite de decision         <- 0.6*oiq + 0.4*diq
 * - defenseIQ   : lecture defensive           <- 0.5*diq + 0.3*oiq + 0.2*spd
 * - passing     : qualite de passe            <- pss
 * - endurance   : reserve d'effort            <- endu (drain et recuperation,
 *                 voir TUNING.stamina* ; le solde borne l'acceleration via
 *                 `physics.fatigueMultiplier` depuis 1.6.0)
 * - height      : taille (m) approx. 1.72 + hgt/100 * 0.44
 */
export const deriveEngineAttributes = (ratings: number[]): EngineAttributes => {
	const hgt = at(ratings, 0);
	const stre = at(ratings, 1);
	const spd = at(ratings, 2);
	const jmp = at(ratings, 3);
	const endu = at(ratings, 4);
	const ins = at(ratings, 5);
	const dnk = at(ratings, 6);
	const ft = at(ratings, 7);
	const fg = at(ratings, 8);
	const tp = at(ratings, 9);
	const oiq = at(ratings, 10);
	const diq = at(ratings, 11);
	const drb = at(ratings, 12);
	const pss = at(ratings, 13);
	const reb = at(ratings, 14);

	return {
		height: 1.72 + (hgt / 100) * 0.44,
		speed: spd,
		jumping: jmp,
		endurance: endu,
		insideShooting: clamp100(0.5 * ins + 0.35 * dnk + 0.15 * fg),
		freeThrow: ft,
		midShooting: clamp100(0.7 * fg + 0.3 * ins),
		threeShooting: tp,
		offenseIQ: clamp100(0.6 * oiq + 0.4 * diq),
		defenseIQ: clamp100(0.5 * diq + 0.3 * oiq + 0.2 * spd),
		rebounding: clamp100(0.6 * reb + 0.2 * stre + 0.2 * jmp),
		passing: pss,
		ballHandling: clamp100(0.8 * drb + 0.2 * spd),
		defense: clamp100(0.6 * diq + 0.4 * drb),
		blocking: clamp100(0.5 * jmp + 0.3 * diq + 0.2 * hgt),
		stealing: clamp100(0.5 * diq + 0.3 * spd + 0.2 * drb),
		fouling: clamp100(100 - 0.6 * diq - 0.4 * stre),
	};
};

/**
 * Forme de la fatigue, partagee par tout ce qu'elle abime (acceleration dans
 * `physics`, adresse dans `shooting`). Exposant > 1 = loi convexe : la reserve
 * compte, la performance tient tant qu'il reste du gaz puis s'effondre. Une loi
 * lineaire faisait payer le meme prix a un joueur frais qui recule d'un cran et
 * a un joueur vide qui recule du meme cran.
 */
export const FATIGUE_CURVATURE = 2;

/** Part [0..1] de performance emportee par la fatigue, a la forme prescrite. */
export const fatigueDepletion = (staminaNow: number): number => {
	const value = Number.isFinite(staminaNow) ? staminaNow : 100;
	const depleted = Math.max(0, Math.min(1, (100 - value) / 100));
	return depleted ** FATIGUE_CURVATURE;
};

/**
 * Vitesse maximale du joueur (m/s), spec section 6.1.
 *
 * Bareme resserre (phase 3 du plan realisme) : l'ancien 4,5 + 3,5 x speed/100
 * promettait jusqu'a 8 m/s, inatteignable tant que le frottement plafonnait a
 * ~4,3 et au-dessus du max reel (5,53 m/s sur SportVU 2015-16). 4,0 a 5,9 m/s
 * couvre le p99 reel (4,93) et le max (5,53) sans inventer de sprinteurs a 8.
 */
export const maxPlayerSpeed = (a: EngineAttributes): number =>
	4.0 + 1.9 * (a.speed / 100);

/** Acceleration maximale (m/s^2), spec section 6.1. */
export const maxPlayerAcceleration = (a: EngineAttributes): number =>
	// 1.25.0 : 4 + 5 x -> 2,5 + 3,15 x (-30 % a 70/50) : la porte cinematique
	// demande accel p90 <= 1,3x le reel ; le lacet de course et l'aide plus
	// profonde avaient pousse la mesure a 2,33 m/s2 contre 2,24 max.
	2.5 + 3.15 * ((0.7 * a.speed + 0.3 * a.jumping) / 100);

/** Vitesse max de la balle portee. */
export const dribbleSpeed = (a: EngineAttributes): number =>
	Math.max(3.2, maxPlayerSpeed(a) * 0.72);

export const emptyAttributes = (): EngineAttributes =>
	deriveEngineAttributes([]);

/** Distance de reference pour les calculs de tir (m). */
export const SHOOTING_ZONES = {
	atRim: 1.6,
	lowPost: 3.2,
	midRange: 5.2,
	threePointer: 7.5,
};

export const zoneFor = (
	dist: number,
	cfg: SportConfig,
): "atRim" | "lowPost" | "midRange" | "threePointer" => {
	if (dist <= 2.0) {
		return "atRim";
	}
	if (dist <= 4.0) {
		return "lowPost";
	}
	if (dist > cfg.threePointRadius) {
		return "threePointer";
	}
	return "midRange";
};
