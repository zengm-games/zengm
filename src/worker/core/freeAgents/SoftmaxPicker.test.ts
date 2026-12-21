import { afterEach, assert, test, vi } from "vitest";
import { SoftmaxPicker } from "./SoftmaxPicker.ts";

afterEach(() => {
	vi.restoreAllMocks();
});

const makeCandidates = (values: number[]) =>
	values.map((softmaxValue, index) => ({ index, softmaxValue }));

// Probability of each candidate being picked, from evenly spaced random numbers
const getProbs = (
	picker: SoftmaxPicker<ReturnType<typeof makeCandidates>[number]>,
	available: ReturnType<typeof makeCandidates>,
) => {
	const N = 10000;
	const probs = new Map(available.map((p) => [p.index, 0]));
	const random = vi.spyOn(Math, "random");
	for (let i = 0; i < N; i++) {
		random.mockReturnValueOnce((i + 0.5) / N);
		const { index } = picker.pick(available);
		probs.set(index, probs.get(index)! + 1 / N);
	}
	return available.map((p) => probs.get(p.index)!);
};

test("probabilities are softmax of value divided by the highest available value", () => {
	const param = 2;
	const candidates = makeCandidates([10, 40, 20, 30]);
	const picker = new SoftmaxPicker(candidates, param);

	// Not all available, so the highest value changes
	for (const available of [candidates, [candidates[0]!, candidates[2]!]]) {
		const maxValue = Math.max(...available.map((p) => p.softmaxValue));
		const weights = available.map((p) =>
			Math.exp((param * p.softmaxValue) / maxValue),
		);
		const total = Math.sumPrecise(weights);

		const probs = getProbs(picker, available);
		for (const [i, prob] of probs.entries()) {
			assert.closeTo(prob, weights[i]! / total, 1e-3);
		}
	}
});

test("equal probabilities when the highest value is 0", () => {
	const candidates = makeCandidates([0, 0, -10, 0]);
	const probs = getProbs(new SoftmaxPicker(candidates, 2), candidates);
	for (const prob of probs) {
		assert.closeTo(prob, 0.25, 1e-3);
	}
});
