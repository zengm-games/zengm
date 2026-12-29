/**
 * Get a random number selected from a uniform distribution.
 *
 * @memberOf util.random
 * @param {number} a Minimum number that can be returned.
 * @param {number} b Maximum number that can be returned.
 * @return {number} Random number from uniform distribution.
 */
export const uniform = (a: number, b: number): number => {
	return Math.random() * (b - a) + a;
};

// https://stackoverflow.com/a/19303725/786644
export const uniformSeed = (seed?: number): number => {
	if (seed === undefined) {
		return Math.random();
	}

	const x = Math.sin(seed) * 10000;
	return x - Math.floor(x);
};

/**
 * Makes a function that works like Math.random, except it returns the same sequence of numbers every time for a given seed.
 *
 * Use this when you need many reproducible random numbers. uniformSeed is for when you need just one random number determined by a seed, and it should not be replaced with this because that would change results in existing leagues.
 *
 * This is the mulberry32 algorithm. The seed is truncated to an integer.
 */
export const makeSeededRandom = (seed: number) => {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
};

/**
 * Choose a random integer from [a, b]
 *
 * @memberOf util.random
 * @param {number} a Minimum integer that can be returned.
 * @param {number} b Maximum integer that can be returned.
 * @return {number} Random integer between a and b.
 */
export const randInt = (a: number, b: number, seed?: number): number => {
	const r = seed === undefined ? Math.random() : uniformSeed(seed);
	return Math.floor(r * (1 + b - a)) + a;
};

/**
 * Shuffles a list in place, returning nothing.
 *
 * @memberOf util.random
 * @param {array} list List to be shuffled in place.
 */
export const shuffle = (list: unknown[], seed?: number) => {
	const l = list.length;

	for (let i = 1; i < l; i++) {
		const j = randInt(0, i, seed !== undefined ? seed + i : undefined);

		if (j !== i) {
			const t = list[i]; // swap list[i] and list[j]

			list[i] = list[j];
			list[j] = t;
		}
	}
};

/**
 * Returns a random number from an approximately Gaussian distribution.
 *
 * See: http://www.protonfish.com/random.shtml
 *
 * This is broken and realGauss below is much better. But some things might rely on this broken distribution.
 *
 * @memberOf util.random
 * @param {number} mu Mean (default: 0).
 * @param {number} sigma Standard deviation (default: 1).
 * @return {number} Random number from Gaussian distribution.
 */
export const gauss = (mu: number = 0, sigma: number = 1): number => {
	return (
		(Math.random() * 2 -
			1 +
			(Math.random() * 2 - 1) +
			(Math.random() * 2 - 1)) *
			sigma +
		mu
	);
};

/**
 * Returns a random number from an actually Gaussian distribution.
 *
 * The following implements a random draw via the Marsaglia algorithm.
 * Note that not only is z1 a random Gaussian, but so is z2.
 * If generating random numbers turns out to be a bottleneck, we can
 * cut the time in half by caching z2 rather than throwing it away.
 * For statistician's sake, z1 and z2 are also independent.
 *
 * The Gauss function above is broken, but I don't want to remove it in case
 * other things rely on it. So this is named after the illustrious
 * mysql_real_escape_string function from PHP.
 *
 * @memberOf util.random
 * @param {number} mu Mean (default: 0).
 * @param {number} sigma Standard deviation (default: 1).
 * @param {function} random Source of uniform random numbers in [0, 1), for when the results need to be reproducible (default: Math.random).
 * @return {number} Random number from Gaussian distribution.
 */
export const realGauss = (
	mu: number = 0,
	sigma: number = 1,
	random: () => number = Math.random,
): number => {
	let radius;
	let z1;
	let z2;

	do {
		z1 = 2 * random() - 1;
		z2 = 2 * random() - 1;
		radius = z1 * z1 + z2 * z2;
	} while (radius >= 1 || radius === 0); // only use inside the unit circle

	const marsaglia = Math.sqrt((-2 * Math.log(radius)) / radius);
	return z1 * marsaglia * sigma + mu;
};

export const truncGauss = (
	mu: number = 0,
	sigma: number = 1,
	lowerBound: number = -Infinity,
	upperBound: number = Infinity,
) => {
	let x;

	let i = -1;
	do {
		i += 1;
		if (i > 1000000) {
			throw new Error("Could not find valid random number");
		}

		x = realGauss(mu, sigma);
	} while (x < lowerBound || x > upperBound);

	return x;
};

/**
 * Choose a random element from a non-empty array.
 *
 * @memberOf util.random
 * @param {number} x Array to choose a random value from.
 */
export const choice = <T>(
	x: readonly T[],
	weightInput?: ((a: T, index: number) => number) | number[],
	seed?: number,
): T => {
	// Only one random number is drawn, so this is the seed for it
	const seed2 = seed === undefined ? undefined : seed + 1;

	if (weightInput === undefined) {
		return x[Math.floor(uniformSeed(seed2) * x.length)]!;
	}

	// Game simulations call this for almost every play, so it uses plain loops rather than map/reduce/findIndex with callbacks
	const weightsIsArray = Array.isArray(weightInput);
	const numWeights = weightsIsArray ? weightInput.length : x.length;
	const cumsums: number[] = [];
	let sum = 0;
	for (let i = 0; i < numWeights; i++) {
		let weight = weightsIsArray ? weightInput[i]! : weightInput(x[i]!, i);
		if (weight < 0 || Number.isNaN(weight)) {
			weight = Number.MIN_VALUE;
		}

		sum += weight;
		cumsums.push(sum);
	}

	const rand = uniformSeed(seed2) * sum;
	let ind = -1;
	for (let i = 0; i < cumsums.length; i++) {
		if (cumsums[i]! >= rand) {
			ind = i;
			break;
		}
	}
	return x[ind]!;
};
