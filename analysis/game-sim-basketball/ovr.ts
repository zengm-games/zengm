import { parseArgs } from "node:util";
import { mean } from "./metrics.ts";
import { DEFAULT_NUM_THREADS, type Pool, usePool } from "./pool.ts";
import type { OvrResult } from "./types.ts";

const HELP = `Usage: node analysis/game-sim-basketball/ovr.ts [options]

Finds the player and team ovr formulas that best predict who wins, and prints
the numbers to put in player/ovrFormula.basketball.ts and team/ovr.basketball.ts

Run this after any change that affects how valuable ratings are. After a big
change, run it again with the new numbers, because coaches use ovr too.

Options:
  --scale <n>    Multiply the number of games, like 0.1 for a quick look
                 (default 1)
  --seed <n>     Use different random players (default 1)
  --settings <json>  Use different league settings, to see if the formulas still
                 work, like '{"threePointTendencyFactor":0.5}'
  --threads <n>  Each one uses about 1 GB of memory (default is based on your
                 CPU, up to 8)`;

const NUM_PLAYERS_PER_TEAM = 13;

// Players after this barely play
const NUM_PLAYERS_IN_TEAM_OVR = 10;

// Players who are good enough to be on a team have about this average ovr, and the best 2% (about 8 per season) are at least STAR_OVR
const AVERAGE_OVR = 51;
const STAR_OVR = 70;
const STAR_PERCENTILE = 0.98;

// Every rating should be worth something
const MIN_WEIGHT = 0.001;

/**
 * Solve A * x = b, for a symmetric positive definite matrix A. Both are changed in place.
 */
const solve = (A: Float64Array[], b: Float64Array) => {
	const n = b.length;
	for (let i = 0; i < n; i++) {
		for (let j = i + 1; j < n; j++) {
			const factor = A[j]![i]! / A[i]![i]!;
			for (let k = i; k < n; k++) {
				A[j]![k]! -= factor * A[i]![k]!;
			}
			b[j]! -= factor * b[i]!;
		}
	}
	for (let i = n - 1; i >= 0; i--) {
		for (let k = i + 1; k < n; k++) {
			b[i]! -= A[i]![k]! * b[k]!;
		}
		b[i]! /= A[i]![i]!;
	}
	return b;
};

type Data = {
	keys: string[];
	numTeams: number;
	ratings: Float64Array;
	ovrs: Float64Array;
	games: Float64Array;

	// Average margin of each team, in two separate halves of its games. What they have in common is talent, and the rest is luck.
	halves: [Float64Array, Float64Array];
	talentVariance: number;
};

const covariance = (xs: Float64Array, ys: Float64Array) => {
	const xAverage = mean(Array.from(xs));
	const yAverage = mean(Array.from(ys));
	let sum = 0;
	for (let i = 0; i < xs.length; i++) {
		sum += (xs[i]! - xAverage) * (ys[i]! - yAverage);
	}
	return sum / xs.length;
};

const combine = (results: OvrResult[]): Data => {
	const concat = (key: "ratings" | "ovrs" | "games") => {
		const output = new Float64Array(
			results.reduce((sum, result) => sum + result[key].length, 0),
		);
		let offset = 0;
		for (const result of results) {
			output.set(result[key], offset);
			offset += result[key].length;
		}
		return output;
	};

	const games = concat("games");
	let numTeams = 0;
	let i = 0;
	for (const result of results) {
		for (let j = 0; j < result.games.length; j += 3) {
			games[i]! += numTeams;
			games[i + 1]! += numTeams;
			i += 3;
		}
		numTeams += result.ovrs.length / NUM_PLAYERS_PER_TEAM;
	}

	const halves: Data["halves"] = [
		new Float64Array(numTeams),
		new Float64Array(numTeams),
	];
	const counts = [new Float64Array(numTeams), new Float64Array(numTeams)];
	for (let j = 0; j < games.length; j += 3) {
		const [home, away, margin] = [games[j]!, games[j + 1]!, games[j + 2]!];
		for (const [t, sign] of [
			[home, 1],
			[away, -1],
		] as const) {
			const half = counts[0]![t]! > counts[1]![t]! ? 1 : 0;
			halves[half][t]! += sign * margin;
			counts[half]![t]! += 1;
		}
	}
	for (const half of [0, 1] as const) {
		for (let t = 0; t < numTeams; t++) {
			halves[half][t]! /= counts[half]![t]!;
		}
	}

	return {
		keys: results[0]!.keys,
		numTeams,
		ratings: concat("ratings"),
		ovrs: concat("ovrs"),
		games,
		halves,
		talentVariance: covariance(...halves),
	};
};

// How much of the difference between teams is predicted, not including luck
const getAccuracy = (data: Data, predicted: Float64Array) => {
	const [cov0, cov1] = data.halves.map((half) => covariance(predicted, half));
	const explained =
		((cov0! + cov1!) / 2) ** 2 /
		(covariance(predicted, predicted) * data.talentVariance);
	return {
		correlation: Math.sqrt(explained),
		miss: Math.sqrt(Math.max(0, data.talentVariance * (1 - explained))),
	};
};

/**
 * Least squares fit of home team margin to the difference between two teams. features has numFeatures numbers for each team.
 */
const fitMargins = (
	data: Data,
	features: Float64Array,
	numFeatures: number,
	offsets?: Float64Array,
) => {
	const A = Array.from(
		{ length: numFeatures },
		() => new Float64Array(numFeatures),
	);
	const b = new Float64Array(numFeatures);
	const diffs = new Float64Array(numFeatures);
	const { games } = data;
	for (let i = 0; i < games.length; i += 3) {
		const home = games[i]!;
		const away = games[i + 1]!;
		let margin = games[i + 2]!;
		if (offsets) {
			margin -= offsets[home]! - offsets[away]!;
		}
		for (let j = 0; j < numFeatures; j++) {
			diffs[j] =
				features[home * numFeatures + j]! - features[away * numFeatures + j]!;
		}
		for (let j = 0; j < numFeatures; j++) {
			const diff = diffs[j]!;
			b[j]! += diff * margin;
			const row = A[j]!;
			for (let k = j; k < numFeatures; k++) {
				row[k]! += diff * diffs[k]!;
			}
		}
	}
	for (let j = 0; j < numFeatures; j++) {
		for (let k = 0; k < j; k++) {
			A[j]![k] = A[k]![j]!;
		}
	}
	return solve(A, b);
};

type PlayerFormula = {
	means: number[];

	// Points per game from +1 in each rating
	weights: Float64Array;

	// Added for every point of hgt above the cutoff
	tall: { weight: number; cutoff: number };
};

const getPlayerValues = (
	data: Data,
	{ means, tall, weights }: PlayerFormula,
) => {
	const numKeys = data.keys.length;
	const hgtIndex = data.keys.indexOf("hgt");
	const values = new Float64Array(data.ovrs.length);
	for (let i = 0; i < values.length; i++) {
		const offset = i * numKeys;
		for (let j = 0; j < numKeys; j++) {
			values[i]! += weights[j]! * (data.ratings[offset + j]! - means[j]!);
		}
		values[i]! +=
			tall.weight * Math.max(0, data.ratings[offset + hgtIndex]! - tall.cutoff);
	}
	return values;
};

// How much the best player on a team matters, then the 2nd best, etc
const getRankWeights = (decay: number) => {
	return Array.from({ length: NUM_PLAYERS_PER_TEAM }, (_, i) =>
		i < NUM_PLAYERS_IN_TEAM_OVR ? Math.exp(-decay * i) : 0,
	);
};

// A player's value is a weighted sum of his ratings, plus something extra for tall players. For a given cutoff of how tall that is, everything is linear.
const fitPlayers = (
	data: Data,
	decay: number,
	cutoff: number,
): PlayerFormula => {
	const { keys, numTeams, ratings } = data;
	const numKeys = keys.length;
	const hgtIndex = keys.indexOf("hgt");

	const means = keys.map((_, i) => {
		let sum = 0;
		for (let j = i; j < ratings.length; j += numKeys) {
			sum += ratings[j]!;
		}
		return Math.round(sum / (ratings.length / numKeys));
	});

	// Total weight is 5, because there are 5 players on the court
	const rankWeights = getRankWeights(decay);
	const totalWeight = rankWeights.reduce((sum, weight) => sum + weight, 0);

	const numFeatures = numKeys + 1;
	const features = new Float64Array(numTeams * numFeatures);
	for (let i = 0; i < data.ovrs.length; i++) {
		const weight = (5 * rankWeights[i % NUM_PLAYERS_PER_TEAM]!) / totalWeight;
		const offset = Math.floor(i / NUM_PLAYERS_PER_TEAM) * numFeatures;
		for (let j = 0; j < numKeys; j++) {
			features[offset + j]! += weight * (ratings[i * numKeys + j]! - means[j]!);
		}
		features[offset + numKeys]! +=
			weight * Math.max(0, ratings[i * numKeys + hgtIndex]! - cutoff);
	}

	const fit = fitMargins(data, features, numFeatures);
	return {
		means,
		weights: fit.slice(0, numKeys),
		tall: { weight: fit[numKeys]!, cutoff },
	};
};

// Weighted sum of the best 10 players on each team, by whatever number is used to rate them
const getTeamSums = (
	data: Data,
	playerValues: Float64Array,
	rankWeights: number[],
) => {
	const sums = new Float64Array(data.numTeams);
	for (let t = 0; t < data.numTeams; t++) {
		const values = playerValues
			.slice(t * NUM_PLAYERS_PER_TEAM, (t + 1) * NUM_PLAYERS_PER_TEAM)
			.sort()
			.reverse();
		for (const [i, weight] of rankWeights.entries()) {
			sums[t]! += weight * values[i]!;
		}
	}
	return sums;
};

const fitTeams = (data: Data, playerValues: Float64Array) => {
	let best;
	for (let decay = 0; decay <= 0.3; decay += 0.004) {
		const sums = getTeamSums(data, playerValues, getRankWeights(decay));
		const accuracy = getAccuracy(data, sums);
		if (!best || accuracy.correlation > best.accuracy.correlation) {
			best = { accuracy, decay, sums };
		}
	}

	const { accuracy, decay, sums } = best!;
	const a = fitMargins(data, sums, 1)[0]!;
	return { a, accuracy, b: -decay, k: a * mean(Array.from(sums)) };
};

const round = (value: number, digits: number) => Number(value.toFixed(digits));

const { values: args } = parseArgs({
	options: {
		help: { type: "boolean" },
		scale: { type: "string", default: "1" },
		seed: { type: "string", default: "1" },
		settings: { type: "string", default: "{}" },
		threads: { type: "string", default: String(DEFAULT_NUM_THREADS) },
	},
});

const main = async (pool: Pool) => {
	const scale = Number(args.scale);
	const simulate = async (
		numLeagues: number,
		{
			numGames,
			numRosters,
			playoffs,
			shuffled,
		}: {
			numGames: number;
			numRosters: number;
			playoffs: boolean;
			shuffled: boolean;
		},
	) => {
		const results = await Promise.all(
			Array.from({ length: Math.ceil(scale * numLeagues) }, (_, i) =>
				pool.run<OvrResult>({
					type: "ovr",
					seed: 1000 * Number(args.seed) + i,
					numGames,
					numRosters,
					playoffs,
					settings: JSON.parse(args.settings),
					shuffled,
				}),
			),
		);
		return combine(results);
	};

	// Shuffled rosters are best for player ovr, because then teams differ more. Real ones are best for team ovr, because the best players on a team aren't random.
	const normal = { numGames: 40, numRosters: 1, shuffled: false };
	const [shuffledData, regularData, playoffsData] = await Promise.all([
		simulate(300, {
			numGames: 10,
			numRosters: 10,
			playoffs: false,
			shuffled: true,
		}),
		simulate(400, { ...normal, playoffs: false }),
		simulate(400, { ...normal, playoffs: true }),
	]);

	let best;
	for (const decay of [0, 0.03, 0.06, 0.09, 0.12]) {
		for (let cutoff = 40; cutoff <= 64; cutoff += 4) {
			const formula = fitPlayers(shuffledData, decay, cutoff);
			const { accuracy } = fitTeams(
				shuffledData,
				getPlayerValues(shuffledData, formula),
			);
			if (!best || accuracy.correlation > best.accuracy.correlation) {
				best = { accuracy, formula };
			}
		}
	}
	const { formula } = best!;
	const { keys } = shuffledData;

	const sorted = getPlayerValues(shuffledData, formula).sort();
	const average = sorted[Math.floor(sorted.length / 2)]!;
	const star = sorted[Math.floor(STAR_PERCENTILE * sorted.length)]!;
	const multiplier = (STAR_OVR - AVERAGE_OVR) / (star - average);

	const intercept = round(AVERAGE_OVR - multiplier * average, 1);
	const rounded: PlayerFormula = {
		means: formula.means,
		weights: formula.weights.map((weight) =>
			Math.max(MIN_WEIGHT, round(multiplier * weight, 3)),
		),
		tall: {
			weight: round(multiplier * formula.tall.weight, 3),
			cutoff: formula.tall.cutoff,
		},
	};

	const getOvrs = (data: Data) =>
		getPlayerValues(data, rounded).map((value) =>
			Math.round(intercept + value),
		);

	const regular = fitTeams(regularData, getOvrs(regularData));
	const playoffs = fitTeams(playoffsData, getOvrs(playoffsData));

	console.log("In player/ovrFormula.basketball.ts\n\nOVR_WEIGHTS\n");
	for (const [i, key] of keys.entries()) {
		console.log(
			`\t${key}: { weight: ${rounded.weights[i]}, mean: ${rounded.means[i]} },`,
		);
	}
	console.log(
		`\nOVR_TALL = { weight: ${rounded.tall.weight}, cutoff: ${rounded.tall.cutoff} }\nINTERCEPT = ${intercept}`,
	);
	console.log("\ngetCoefficients in team/ovr.basketball.ts\n");
	for (const [name, { a, b, k }] of [
		["playoffs", playoffs],
		["regular season", regular],
	] as const) {
		console.log(
			`\t{ a: ${round(a, 4)}, b: ${round(b, 3)}, k: ${round(k, 2)} } // ${name}`,
		);
	}

	console.log(
		"\nHow well team ovr predicts margin of victory, not including luck\n",
	);
	const describe = (
		name: string,
		{ correlation, miss }: { correlation: number; miss: number },
	) => {
		console.log(
			`\t${name}: correlation ${correlation.toFixed(3)}, typical miss ${miss.toFixed(2)} points`,
		);
	};
	for (const [name, data, fit] of [
		["Shuffled rosters", shuffledData, undefined],
		["Regular season", regularData, regular],
		["Playoffs", playoffsData, playoffs],
	] as const) {
		// Refit team ovr in both cases, so this is only about player ovr
		describe(`${name}, current player ovr`, fitTeams(data, data.ovrs).accuracy);
		describe(
			`${name}, new player ovr`,
			(fit ?? fitTeams(data, getOvrs(data))).accuracy,
		);
	}
};

if (args.help) {
	console.log(HELP);
} else {
	await usePool(Number(args.threads), main);
}
