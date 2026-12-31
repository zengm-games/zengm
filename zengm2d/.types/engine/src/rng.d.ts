/**
 * PRNG deterministe.
 *
 * Regle absolue du moteur (spec section 11) : aucun `Math.random`.
 * Tous les tirages passent par un `Rng` seme, et les tirages "metier" passent
 * par des canaux nommes, afin que l'ajout d'un tirage a un endroit du code ne
 * decale pas les tirages d'un autre endroit.
 */
export type RngState = {
    s0: number;
    s1: number;
    s2: number;
    s3: number;
};
export declare class Rng {
    s0: number;
    s1: number;
    s2: number;
    s3: number;
    calls: number;
    constructor(seed: string | number | RngState);
    /** Etat courant, serialisable, pour reprendre une simulation. */
    state(): RngState;
    /** Entier 32 bits non signe (xorshift128). */
    nextUint32(): number;
    /** Flottant dans [0, 1). */
    next(): number;
    /** Entier dans [min, max] inclus. */
    int(min: number, max: number): number;
    /** Flottant dans [min, max). */
    float(min: number, max: number): number;
    /** Vrai avec la probabilite `p`. */
    bool(p: number): boolean;
    /** Loi normale (Box-Muller). */
    gauss(mean?: number, sigma?: number): number;
    /** Loi normale tronquee dans [min, max]. */
    truncGauss(mean: number, sigma: number, min: number, max: number): number;
    /** Choix uniforme dans un tableau non vide. */
    pick<T>(items: T[]): T;
    /**
     * Canal derive : flux independant et stable.
     * `rng.channel("shot", tick, pid)` produit toujours le meme flux, quel que
     * soit l'ordre dans lequel les canaux sont consommes.
     */
    channel(name: string, ...ints: number[]): Rng;
    /** Melange Fisher-Yates deterministe (copie). */
    shuffled<T>(items: T[]): T[];
}
