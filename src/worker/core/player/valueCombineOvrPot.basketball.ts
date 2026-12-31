import { interpolate } from "../../../common/interpolate.ts";

/**
 * How much current ability and potential matter at each age. In between, it's interpolated.
 *
 * Some players get better and some get worse, so what is a player worth over the next 4 seasons? Value is the ovr of a player who would help a team just as much in those seasons, if his ovr never changed. These numbers come from analysis/game-sim-basketball/value.ts, so run that again after changing progs.
 */
const AGES = [20, 21, 22, 23, 24, 25, 26, 27, 28, 30, 32, 34, 36];
const CURRENT = [
	0.56, 0.58, 0.63, 0.73, 0.85, 0.89, 0.925, 0.965, 0.95, 0.935, 0.915, 0.895,
	0.87,
];
const POTENTIAL = [0.44, 0.42, 0.37, 0.27, 0.15, 0.1, 0.05, 0, 0, 0, 0, 0, 0];

export const valueCombineOvrPotBasketball = (
	current: number,
	potential: number,
	age: number,
) => {
	return (
		interpolate(AGES, CURRENT, age) * current +
		interpolate(AGES, POTENTIAL, age) * potential
	);
};
