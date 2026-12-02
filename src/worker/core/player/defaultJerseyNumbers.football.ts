import type { JerseyNumbers } from "../../../common/types.ts";

// Every number in the inclusive ranges gets weight 1
const uniform = (...ranges: [number, number][]) => {
	const weights: Record<string, number> = {};
	for (const [min, max] of ranges) {
		for (let i = min; i <= max; i++) {
			weights[String(i)] = 1;
		}
	}
	return weights;
};

// Only position ranges for now, no data on how common each number is within a range
export const defaultJerseyNumbersFootball: JerseyNumbers = {
	default: uniform([1, 99]),
	positions: {
		QB: uniform([1, 19]),
		RB: uniform([1, 49], [80, 89]),
		WR: uniform([1, 49], [80, 89]),
		TE: uniform([1, 49], [80, 90]),
		OL: uniform([50, 79]),
		DL: uniform([50, 79], [90, 99]),
		LB: uniform([1, 59], [90, 99]),
		CB: uniform([1, 49]),
		S: uniform([1, 49]),
		K: uniform([1, 19]),
		P: uniform([1, 19]),
	},
};
