type Candidate = {
	// Unique for each candidate, and small enough to be an array index
	index: number;
	softmaxValue: number;
};

// Randomly picks from subsets of the same candidates many times, with probabilities from softmax of softmaxValue divided by the highest softmaxValue in the subset.
//
// A candidate's weight depends only on his own value and the highest value in the subset. There are few distinct highest values, so weights are cached for each one, rather than calling Math.exp for every candidate on every pick.
export class SoftmaxPicker<T extends Candidate> {
	private candidates: T[];
	private param: number;
	private weightsByMaxValue = new Map<number, number[]>();

	constructor(candidates: T[], param: number) {
		this.candidates = candidates;
		this.param = param;
	}

	private getWeights(maxValue: number) {
		let weights = this.weightsByMaxValue.get(maxValue);
		if (!weights) {
			weights = [];
			for (const { index, softmaxValue } of this.candidates) {
				weights[index] =
					maxValue === 0 ? 1 : Math.exp((this.param * softmaxValue) / maxValue);
			}
			this.weightsByMaxValue.set(maxValue, weights);
		}
		return weights;
	}

	// available must not be empty
	pick(available: T[]): T {
		let maxValue = -Infinity;
		for (const { softmaxValue } of available) {
			if (softmaxValue > maxValue) {
				maxValue = softmaxValue;
			}
		}

		const weights = this.getWeights(maxValue);

		let total = 0;
		for (const { index } of available) {
			total += weights[index]!;
		}

		const draw = Math.random() * total;
		let cumulative = 0;
		for (const p of available) {
			cumulative += weights[p.index]!;
			if (cumulative >= draw) {
				return p;
			}
		}

		// Only possible if total is not finite
		return available.at(-1)!;
	}
}
