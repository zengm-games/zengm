import { interpolate } from "../../../common/interpolate.ts";
import type { RatingKeyNotHgt } from "./genRatingLuck.basketball.ts";

// Besides being used for progs, this file is also used by some scripts in the bbgm-rosters repo that make ratings for real players. Those run directly in Node, so don't import anything that only works in the game.

/**
 * Average change in each rating for a player turning this age. In between, it's interpolated.
 *
 * Athletic ability peaks first, and skills hold up the longest, so different types of players age differently.
 */
const AGES = [20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 42];
const AVERAGE_CHANGE: Record<RatingKeyNotHgt, number[]> = {
	stre: [2.7, 1.6, 0.7, 0.2, -0.2, -0.7, -0.9, -1.2, -1.6, -2.1, -3.3],
	spd: [1.5, 0.6, -0.1, -0.6, -1.1, -1.4, -1.8, -2.1, -2.5, -2.9, -4.3],
	jmp: [1.4, 0.4, -0.3, -0.8, -1.4, -1.9, -2.2, -2.7, -3.1, -3.6, -5.3],
	endu: [3.1, 1.8, 0.6, -0.2, -0.8, -1.2, -1.6, -2, -2.5, -3.1, -4.3],
	ins: [2.7, 1.7, 0.8, 0.2, -0.2, -0.4, -0.6, -0.8, -1.1, -1.5, -2.3],
	dnk: [1.8, 0.8, 0.1, -0.2, -0.7, -1, -1.1, -1.5, -1.9, -2.3, -3.3],
	ft: [2.1, 1.3, 0.7, 0.2, 0, -0.1, -0.1, -0.2, -0.4, -0.6, -1.3],
	fg: [2.5, 1.6, 0.8, 0.2, 0, -0.2, -0.4, -0.6, -0.9, -1.2, -2.3],
	tp: [2.7, 1.7, 0.9, 0.3, 0, -0.2, -0.4, -0.6, -0.9, -1.2, -2.3],
	oiq: [3.5, 2.4, 1.2, 0.6, 0, -0.2, -0.4, -0.5, -0.8, -1.1, -2.3],
	diq: [3.5, 2.4, 1.2, 0.5, 0, -0.4, -0.7, -1, -1.4, -1.8, -2.8],
	drb: [2.1, 1.2, 0.4, 0, -0.3, -0.6, -0.7, -0.9, -1.2, -1.5, -2.3],
	pss: [2.3, 1.4, 0.7, 0.2, -0.1, -0.3, -0.5, -0.7, -1, -1.3, -2.3],
	reb: [2, 1.1, 0.3, 0, -0.3, -0.6, -0.7, -0.9, -1.2, -1.5, -2.3],
};

export const getAverageProg = (key: RatingKeyNotHgt, age: number) =>
	interpolate(AGES, AVERAGE_CHANGE[key], age);

/**
 * Average change in a rating from one age to another. If toAge is younger, this is what it takes to undo those progs.
 */
export const getAverageProgsBetween = (
	key: RatingKeyNotHgt,
	fromAge: number,
	toAge: number,
) => {
	let sum = 0;
	for (
		let age = Math.min(fromAge, toAge) + 1;
		age <= Math.max(fromAge, toAge);
		age++
	) {
		sum += getAverageProg(key, age);
	}

	return toAge >= fromAge ? sum : -sum;
};
