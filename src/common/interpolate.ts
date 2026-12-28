/**
 * Linear interpolation of the line through these points. xs must be sorted. Outside of the range of xs, it's the first or last y.
 */
export const interpolate = (xs: number[], ys: number[], x: number) => {
	if (x <= xs[0]!) {
		return ys[0]!;
	}

	for (let i = 1; i < xs.length; i++) {
		if (x <= xs[i]!) {
			const fraction = (x - xs[i - 1]!) / (xs[i]! - xs[i - 1]!);
			return (1 - fraction) * ys[i - 1]! + fraction * ys[i]!;
		}
	}

	return ys.at(-1)!;
};
