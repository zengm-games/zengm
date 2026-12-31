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
export declare const PLAYER_VELOCITY_DAMPING = 0.985;
export declare const GRAVITY = 9.81;
export declare const FLOOR_RESTITUTION = 0.75;
export declare const FLOOR_TANGENTIAL_LOSS = 0.18;
export declare const MIN_BODY_DISTANCE = 0.6;
/** Rattrapage de chevauchement par tick (m) : 1,2 m/s au pas de 60 Hz. */
export declare const MAX_SEPARATION_STEP = 0.02;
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
export declare const FATIGUE_ACCEL_PENALTY = 0.55;
/** Multiplicateur [1 - penalty .. 1] applique a l'acceleration. */
export declare const fatigueMultiplier: (staminaNow: number) => number;
/**
 * Plancher de la vitesse d'approche (m/s). En 1.3.0 il fallait 1,2 m/s pour que
 * la vitesse mediane atteigne 1,42 (le mouvement n'etait que du sur-place
 * oscillant). Avec l'espacement elargi et les changements de spot, la vitesse
 * mediane etait montee a 2,38 m/s : le plancher est redescendu a 0,30 pour
 * laisser le joueur s'arreter a sa place (vitesse mediane 1,65 m/s, reel 1,42).
 */
export declare const ARRIVAL_MIN_SPEED_MPS = 0.3;
/**
 * Deceleration d'approche (m/s^2) utilisee pour plafonner la vitesse a mesure
 * qu'on approche la cible. Le plafond precedent utilisait l'acceleration MAXIMALE
 * du joueur (`sqrt(2 * aMax * d)` = 2,7 m/s a 1 m, 3,8 a 2 m) : le joueur
 * foncait sur son spot puis freinait au dernier tick, ce qui remplissait la
 * distribution la ou le reel a son median (1,42 m/s) et la vidait entre 1 et
 * 2 m/s. Une deceleration confortable de 1,2 m/s^2 donne 1,55 m/s a 1 m et
 * 2,2 a 2 m — l'allure d'un joueur qui rejoint sa place, pas d'un sprint.
 */
export declare const ARRIVAL_COMFORT_DECEL_MPS2 = 1.2;
/**
 * Rayon d'arrivee (m) sous lequel on freine au lieu de pousser. Mesure : le
 * porter a 0,10 puis 0,18 m coutait 11 et 21 % de vitesse mediane (1,06 -> 0,94 ->
 * 0,84 m/s) et 4 % de distance parcourue par minute — un joueur qui s'arrete net
 * a 18 cm de sa place est un joueur fige a l'ecran.
 */
export declare const ARRIVE_RADIUS_M = 0.05;
/**
 * Integre un joueur vers sa cible : acceleration bornee par les attributs,
 * frottement, vitesse max, bornage au terrain. Deterministe (pas d'aleatoire).
 */
export declare const steerPlayer: (p: SimPlayer, dt: number, cfg: SportConfig) => void;
/**
 * Separation des corps : ordre fixe par (team, pid) pour rester deterministe.
 *
 * Le recouvrement est rattrape par pas borne, pas d'un coup. Un teleport de
 * position est une vitesse inventee : la mesure cinematique lisait 9,99 m/s de
 * pointe alors que `maxPlayerSpeed` borne a 8, — l'empreinte d'un ecartement
 * instantane de 0,3 m en un tick, et a l'oeil un joueur qui traverse le terrain
 * sans courir.
 */
export declare const separateBodies: (players: SimPlayer[]) => void;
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
export declare const solveBallisticVelocity: (from: {
    x: number;
    y: number;
    z: number;
}, to: {
    x: number;
    y: number;
    z: number;
}, flightTime: number, gravity?: number) => {
    vx: number;
    vy: number;
    vz: number;
};
export declare const stepProjectile: (b: Projectile, dt: number) => {
    bounced: boolean;
    landed: boolean;
};
/** Temps de vol plausible d'un tir en fonction de la distance. */
export declare const shotFlightTime: (distance: number) => number;
/** Temps de vol d'une passe. */
export declare const passFlightTime: (distance: number) => number;
