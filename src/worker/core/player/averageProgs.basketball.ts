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
	stre: [2.3, 1.4, 0.6, 0.2, -0.2, -0.7, -1, -1.4, -1.8, -2.3, -3.5],
	spd: [1.1, 0.4, -0.2, -0.6, -1.1, -1.4, -1.9, -2.3, -2.7, -3.1, -4.5],
	jmp: [1, 0.2, -0.4, -0.8, -1.4, -1.9, -2.3, -2.9, -3.3, -3.8, -5.5],
	endu: [2.7, 1.6, 0.5, -0.2, -0.8, -1.2, -1.7, -2.2, -2.7, -3.3, -4.5],
	ins: [2.3, 1.5, 0.7, 0.2, -0.2, -0.4, -0.7, -1, -1.3, -1.7, -2.5],
	dnk: [1.4, 0.6, 0, -0.2, -0.7, -1, -1.2, -1.7, -2.1, -2.5, -3.5],
	ft: [1.7, 1.1, 0.6, 0.2, 0, -0.2, -0.2, -0.4, -0.6, -0.8, -1.5],
	fg: [2.1, 1.4, 0.7, 0.2, 0, -0.2, -0.5, -0.8, -1.1, -1.4, -2.5],
	tp: [2.3, 1.5, 0.8, 0.3, 0, -0.2, -0.5, -0.8, -1.1, -1.4, -2.5],
	oiq: [3.1, 2.2, 1.1, 0.6, 0, -0.2, -0.5, -0.7, -1, -1.3, -2.5],
	diq: [3.1, 2.2, 1.1, 0.5, 0, -0.4, -0.8, -1.2, -1.6, -2, -3],
	drb: [1.7, 1, 0.3, 0, -0.3, -0.6, -0.8, -1.1, -1.4, -1.7, -2.5],
	pss: [1.9, 1.2, 0.6, 0.2, -0.1, -0.3, -0.6, -0.9, -1.2, -1.5, -2.5],
	reb: [1.6, 0.9, 0.2, 0, -0.3, -0.6, -0.8, -1.1, -1.4, -1.7, -2.5],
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
