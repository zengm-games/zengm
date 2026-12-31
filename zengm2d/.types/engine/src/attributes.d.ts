/**
 * Mapping des ratings ZenGM -> attributs moteur (spec section 12.2).
 *
 * Les ratings ZenGM sont stockes dans un tableau de 15 nombres, dans cet ordre
 * exact (source : src/common/constants.basketball.ts) :
 *   hgt, stre, spd, jmp, endu, ins, dnk, ft, fg, tp, oiq, diq, drb, pss, reb
 */
import type { SportConfig } from "./sportConfig.ts";
export declare const ZENGM_RATINGS_ORDER: string[];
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
export declare const deriveEngineAttributes: (ratings: number[]) => EngineAttributes;
/**
 * Forme de la fatigue, partagee par tout ce qu'elle abime (acceleration dans
 * `physics`, adresse dans `shooting`). Exposant > 1 = loi convexe : la reserve
 * compte, la performance tient tant qu'il reste du gaz puis s'effondre. Une loi
 * lineaire faisait payer le meme prix a un joueur frais qui recule d'un cran et
 * a un joueur vide qui recule du meme cran.
 */
export declare const FATIGUE_CURVATURE = 2;
/** Part [0..1] de performance emportee par la fatigue, a la forme prescrite. */
export declare const fatigueDepletion: (staminaNow: number) => number;
/**
 * Vitesse maximale du joueur (m/s), spec section 6.1.
 *
 * Bareme resserre (phase 3 du plan realisme) : l'ancien 4,5 + 3,5 x speed/100
 * promettait jusqu'a 8 m/s, inatteignable tant que le frottement plafonnait a
 * ~4,3 et au-dessus du max reel (5,53 m/s sur SportVU 2015-16). 4,0 a 5,9 m/s
 * couvre le p99 reel (4,93) et le max (5,53) sans inventer de sprinteurs a 8.
 */
export declare const maxPlayerSpeed: (a: EngineAttributes) => number;
/** Acceleration maximale (m/s^2), spec section 6.1. */
export declare const maxPlayerAcceleration: (a: EngineAttributes) => number;
/** Vitesse max de la balle portee. */
export declare const dribbleSpeed: (a: EngineAttributes) => number;
export declare const emptyAttributes: () => EngineAttributes;
/** Distance de reference pour les calculs de tir (m). */
export declare const SHOOTING_ZONES: {
    atRim: number;
    lowPost: number;
    midRange: number;
    threePointer: number;
};
export declare const zoneFor: (dist: number, cfg: SportConfig) => "atRim" | "lowPost" | "midRange" | "threePointer";
