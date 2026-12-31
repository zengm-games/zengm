// Copy a depth chart, so its arrays can be modified without affecting the original. This is a lot faster than deepCopy, and depth charts are copied every time a roster is auto sorted.
export const copyDepth = <T extends Record<string, number[]>>(depth: T) =>
	Object.fromEntries(
		Object.entries(depth).map(([pos, pids]) => [pos, [...pids]]),
	) as T;
