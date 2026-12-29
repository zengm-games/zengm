import { parseArgs } from "node:util";
import { mean, sd } from "./metrics.ts";
import { DEFAULT_NUM_THREADS, type Pool, usePool } from "./pool.ts";
import type { History } from "./types.ts";

const HELP = `Usage: node analysis/game-sim-basketball/value.ts [options]

Plays full random players leagues to find out what players are worth, depending
on ovr, pot, age, and PER, and prints the numbers to put in
player/valueCombineOvrPot.basketball.ts and player/adjustOvrForStats.basketball.ts

Run this after any change to progs, draft prospects, or ovr.

Options:
  --leagues <n>  Number of leagues (default 6)
  --seasons <n>  Seasons in each league (default 30)
  --seed <n>     Use different random players (default 1)
  --threads <n>  Each one uses about 1 GB of memory (default is based on your
                 CPU, up to 8)`;

// At first, players in a new league have no history, and there are too many players of some ages
const NUM_SEASONS_SKIP = 5;

// How far to look ahead. That's about how long most contracts are.
const NUM_FUTURE_SEASONS = 4;

const AGES = [20, 21, 22, 23, 24, 25, 26, 27, 28, 30, 32, 34, 36];

// Until this age, the weights of ovr and pot add up to 1
const LAST_GROWTH_AGE = 24;

// In these leagues, the difference between ovr and pot is about the same for everyone of the same age. So after LAST_GROWTH_AGE, it's impossible to say how much pot should matter. It's not 0 right away, because with real player determinism, pot says more than that.
const LATER_POTENTIAL_WEIGHTS: Record<number, number> = { 25: 0.1, 26: 0.05 };

// Same as defaultOvrMean and defaultOvrStd in player/value.ts
const OVR_MEAN = 47;
const OVR_SD = 10;

const REGULAR_MINUTES = 1000;

// Players worse than this don't help their team at all
const MIN_USEFUL_OVR = 46;

type PlayerSeason = {
	age: number;
	ovr: number;
	pot: number;

	// On the scale from player/value.ts
	normalizedOvr: number;

	min: number;
	per: number;
	vorp: number;

	// ovr in each of the next NUM_FUTURE_SEASONS, or undefined if he retired. This is only defined if the league lasted that long.
	future: (number | undefined)[] | undefined;
};

const getPlayerSeasons = ({ careers, firstSeason, lastSeason }: History) => {
	const ovrsBySeason = new Map<number, number[]>();
	for (const { draftYear, ratings = [] } of careers) {
		for (const { ovr, season } of ratings) {
			if (season > draftYear) {
				const ovrs = ovrsBySeason.get(season) ?? [];
				ovrs.push(ovr);
				ovrsBySeason.set(season, ovrs);
			}
		}
	}
	const scales = new Map(
		Array.from(ovrsBySeason, ([season, ovrs]) => [
			season,
			{ mean: mean(ovrs), sd: sd(ovrs) },
		]),
	);

	const output: PlayerSeason[] = [];
	for (const { draftYear, ratings = [], seasons } of careers) {
		const ovrs = new Map(ratings.map((row) => [row.season, row.ovr]));
		const stats = new Map(seasons.map((row) => [row.season, row]));
		for (const { age, ovr, pot, season } of ratings) {
			if (
				season <= draftYear ||
				season > lastSeason ||
				season < firstSeason + NUM_SEASONS_SKIP
			) {
				continue;
			}
			const scale = scales.get(season)!;
			const row = stats.get(season);
			output.push({
				age,
				ovr,
				pot,
				normalizedOvr: ((ovr - scale.mean) / scale.sd) * OVR_SD + OVR_MEAN,
				min: row?.min ?? 0,
				per: row?.per ?? 0,
				vorp: row?.vorp ?? 0,
				future:
					season + NUM_FUTURE_SEASONS <= lastSeason
						? Array.from({ length: NUM_FUTURE_SEASONS }, (_, i) =>
								ovrs.get(season + i + 1),
							)
						: undefined,
			});
		}
	}
	return output;
};

// Least squares fit of y = intercept + slope * x
const fitLine = (points: { x: number; y: number }[]) => {
	const xMean = mean(points.map(({ x }) => x));
	const yMean = mean(points.map(({ y }) => y));
	let covariance = 0;
	let variance = 0;
	for (const { x, y } of points) {
		covariance += (x - xMean) * (y - yMean);
		variance += (x - xMean) ** 2;
	}
	const slope = covariance / variance;
	return { slope, intercept: yMean - slope * xMean };
};

/**
 * How much does a player with this ovr help his team in one season? Every point matters more for good players than for bad ones, because good players also play more.
 */
const getContributionFormula = (players: PlayerSeason[]) => {
	const groups = Map.groupBy(
		players.filter((p) => p.ovr > MIN_USEFUL_OVR),
		(p) => p.ovr,
	);
	const points = Array.from(groups, ([ovr, group]) => ({
		n: group.length,
		ovr,
		vorp: mean(group.map((p) => p.vorp)),
	}));

	let best;
	for (let exponent = 1; exponent <= 2; exponent += 0.02) {
		let sumXY = 0;
		let sumXX = 0;
		for (const { n, ovr, vorp } of points) {
			const x = (ovr - MIN_USEFUL_OVR) ** exponent;
			sumXY += n * x * vorp;
			sumXX += n * x * x;
		}
		const scale = sumXY / sumXX;
		let error = 0;
		for (const { n, ovr, vorp } of points) {
			error += n * (vorp - scale * (ovr - MIN_USEFUL_OVR) ** exponent) ** 2;
		}
		if (!best || error < best.error) {
			best = { error, exponent, scale };
		}
	}
	const { exponent, scale } = best!;

	return (ovr: number | undefined) =>
		ovr === undefined
			? 0
			: scale * Math.max(0, ovr - MIN_USEFUL_OVR) ** exponent;
};

// Find the x where the error is lowest
const minimize = (
	getError: (x: number) => number,
	[min, max]: [number, number],
	step: number,
) => {
	let best = { error: Infinity, x: min };
	for (let x = min; x <= max; x += step) {
		const error = getError(x);
		if (error < best.error) {
			best = { error, x };
		}
	}
	return best.x;
};

const getAgeWeights = (
	players: PlayerSeason[],
	getContribution: (ovr: number | undefined) => number,
	targetAge: number,
) => {
	// Players with the same ovr have very different futures, so compare averages
	const groups = Array.from(
		Map.groupBy(
			players.filter(
				(p) => p.age === targetAge && p.future && p.ovr > MIN_USEFUL_OVR,
			),
			(p) => Math.round(p.ovr / 3),
		).values(),
		(group) => ({
			n: group.length,
			ovr: mean(group.map((p) => p.ovr)),
			pot: mean(group.map((p) => p.pot)),
			contribution: mean(
				group.map((p) => mean(p.future!.map((ovr) => getContribution(ovr)))),
			),
		}),
	);

	const getError = (current: number, potential: number) => {
		let error = 0;
		for (const { contribution, n, ovr, pot } of groups) {
			const value = current * ovr + potential * pot;
			error += n * (getContribution(value) - contribution) ** 2;
		}
		return error;
	};

	if (targetAge <= LAST_GROWTH_AGE) {
		const potential = minimize((x) => getError(1 - x, x), [0, 1], 0.01);
		return { current: 1 - potential, potential };
	}

	const potential = LATER_POTENTIAL_WEIGHTS[targetAge] ?? 0;
	const current = minimize((x) => getError(x, potential), [0.5, 1.2], 0.005);
	return { current, potential };
};

const { values: args } = parseArgs({
	options: {
		help: { type: "boolean" },
		leagues: { type: "string", default: "6" },
		seasons: { type: "string", default: "30" },
		seed: { type: "string", default: "1" },
		threads: { type: "string", default: String(DEFAULT_NUM_THREADS) },
	},
});

const main = async (pool: Pool) => {
	const histories = await Promise.all(
		Array.from({ length: Number(args.leagues) }, (_, i) =>
			pool.run<History>({
				type: "careers",
				seed: 1000 * Number(args.seed) + i,
				numSeasons: Number(args.seasons),
			}),
		),
	);
	const players = histories.flatMap((history) => getPlayerSeasons(history));

	const { intercept, slope } = fitLine(
		players
			.filter((p) => p.min >= REGULAR_MINUTES)
			.map((p) => ({ x: p.normalizedOvr, y: p.per })),
	);
	console.log("In player/adjustOvrForStats.basketball.ts\n");
	console.log(`PER_SLOPE = ${slope.toFixed(3)}`);
	console.log(`PER_INTERCEPT = ${intercept.toFixed(2)}`);

	const getContribution = getContributionFormula(players);
	const weights = AGES.map((age) =>
		getAgeWeights(players, getContribution, age),
	);
	const format = (key: "current" | "potential") =>
		weights.map((row) => Number(row[key].toFixed(3))).join(", ");
	console.log("\nIn player/valueCombineOvrPot.basketball.ts\n");
	console.log(`AGES = [${AGES.join(", ")}]`);
	console.log(`CURRENT = [${format("current")}]`);
	console.log(`POTENTIAL = [${format("potential")}]`);

	console.log(
		"\nIf any of these change, also update VALUE_BY_PICK and VALUE_BY_QUANTILE in realRosters/setDraftProspectRatings.ts",
	);
};

if (args.help) {
	console.log(HELP);
} else {
	await usePool(Number(args.threads), main);
}
