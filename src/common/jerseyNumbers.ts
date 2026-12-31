import type { JerseyNumbers, JerseyNumberWeights } from "./types.ts";

// Positions without their own numbers use the default numbers
export const getJerseyNumberWeightsForPos = (
	jerseyNumbers: JerseyNumbers,
	pos: string,
): JerseyNumberWeights => {
	return jerseyNumbers.positions?.[pos] ?? jerseyNumbers.default;
};

// Numbers with a weight of 0 are disabled, they can never be picked
export const isJerseyNumberEnabled = (
	weights: JerseyNumberWeights,
	jerseyNumber: string,
) => {
	return Object.hasOwn(weights, jerseyNumber) && weights[jerseyNumber]! > 0;
};

export const getEnabledJerseyNumbers = (weights: JerseyNumberWeights) => {
	return Object.keys(weights).filter((jerseyNumber) =>
		isJerseyNumberEnabled(weights, jerseyNumber),
	);
};
