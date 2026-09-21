/**
 * PRNG deterministe.
 *
 * Regle absolue du moteur (spec section 11) : aucun `Math.random`.
 * Tous les tirages passent par un `Rng` seme, et les tirages "metier" passent
 * par des canaux nommes, afin que l'ajout d'un tirage a un endroit du code ne
 * decale pas les tirages d'un autre endroit.
 */

/** Hachage de chaine -> 4 entiers 32 bits (cyrb128). */
const cyrb128 = (str: string): number[] => {
	let h1 = 1779033703;
	let h2 = 3144134277;
	let h3 = 1013904242;
	let h4 = 2773480762;
	for (let i = 0; i < str.length; i++) {
		const k = str.charCodeAt(i);
		h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
		h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
		h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
		h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
	}
	h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
	h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
	h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
	h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
	return [
		(h1 ^ h2 ^ h3 ^ h4) >>> 0,
		(h2 ^ h1) >>> 0,
		(h3 ^ h1) >>> 0,
		(h4 ^ h1) >>> 0,
	];
};

export type RngState = { s0: number; s1: number; s2: number; s3: number };

export class Rng {
	s0: number;
	s1: number;
	s2: number;
	s3: number;
	calls: number;

	constructor(seed: string | number | RngState) {
		if (typeof seed === "object" && seed !== null && "s0" in seed) {
			this.s0 = seed.s0 >>> 0 || 1;
			this.s1 = seed.s1 >>> 0 || 2;
			this.s2 = seed.s2 >>> 0 || 3;
			this.s3 = seed.s3 >>> 0 || 4;
		} else {
			const [a, b, c, d] = cyrb128(String(seed));
			// Un etat nul ferait degenerer xorshift : on force des bits non nuls.
			this.s0 = a || 0x9e3779b9;
			this.s1 = b || 0x85ebca6b;
			this.s2 = c || 0xc2b2ae35;
			this.s3 = d || 0x27d4eb2f;
		}
		this.calls = 0;
	}

	/** Etat courant, serialisable, pour reprendre une simulation. */
	state(): RngState {
		return { s0: this.s0, s1: this.s1, s2: this.s2, s3: this.s3 };
	}

	/** Entier 32 bits non signe (xorshift128). */
	nextUint32(): number {
		let t = this.s3;
		const s = this.s0;
		this.s3 = this.s2;
		this.s2 = this.s1;
		this.s1 = s;
		t ^= t << 11;
		t ^= t >>> 8;
		this.s0 = (t ^ s ^ (s >>> 19)) >>> 0;
		this.calls++;
		return this.s0;
	}

	/** Flottant dans [0, 1). */
	next(): number {
		return this.nextUint32() / 4294967296;
	}

	/** Entier dans [min, max] inclus. */
	int(min: number, max: number): number {
		if (max <= min) {
			return min;
		}
		return min + Math.floor(this.next() * (max - min + 1));
	}

	/** Flottant dans [min, max). */
	float(min: number, max: number): number {
		return min + this.next() * (max - min);
	}

	/** Vrai avec la probabilite `p`. */
	bool(p: number): boolean {
		if (p <= 0) {
			return false;
		}
		if (p >= 1) {
			return true;
		}
		return this.next() < p;
	}

	/** Loi normale (Box-Muller). */
	gauss(mean = 0, sigma = 1): number {
		let u = this.next();
		if (u < 1e-12) {
			u = 1e-12;
		}
		const v = this.next();
		return mean + sigma * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
	}

	/** Loi normale tronquee dans [min, max]. */
	truncGauss(mean: number, sigma: number, min: number, max: number): number {
		const value = this.gauss(mean, sigma);
		if (value < min) {
			return min;
		}
		if (value > max) {
			return max;
		}
		return value;
	}

	/** Choix uniforme dans un tableau non vide. */
	pick<T>(items: T[]): T {
		return items[this.int(0, items.length - 1)];
	}

	/**
	 * Canal derive : flux independant et stable.
	 * `rng.channel("shot", tick, pid)` produit toujours le meme flux, quel que
	 * soit l'ordre dans lequel les canaux sont consommes.
	 */
	channel(name: string, ...ints: number[]): Rng {
		return new Rng(`${this.s0}:${this.s1}:${this.s2}:${this.s3}|${name}|${ints.join(",")}`);
	}

	/** Melange Fisher-Yates deterministe (copie). */
	shuffled<T>(items: T[]): T[] {
		const out = items.slice();
		for (let i = out.length - 1; i > 0; i--) {
			const j = this.int(0, i);
			const tmp = out[i];
			out[i] = out[j];
			out[j] = tmp;
		}
		return out;
	}
}
