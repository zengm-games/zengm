const fetchJson = async (url: string) => {
	const response = await fetch(url);
	if (!response.ok) {
		throw new Error(`HTTP error ${response.status}`);
	}
	return response.json();
};

export const makePastAndCurrentLoader = <Past, Current, Merged>({
	pastUrl,
	currentUrl,
	merge,
}: {
	pastUrl: string;
	currentUrl: string;
	merge: (past: Past, current: Current) => Merged;
}) => {
	// Cache the promise rather than the result, so concurrent calls (like a prefetch followed by actually creating a league) only fetch once
	let cachedPromise: Promise<Merged> | undefined;

	return () => {
		if (!cachedPromise) {
			cachedPromise = (async () => {
				const [past, current] = await Promise.all([
					fetchJson(pastUrl) as Promise<Past>,
					fetchJson(currentUrl) as Promise<Current>,
				]);
				return merge(past, current);
			})();

			// Allow retrying after an error
			cachedPromise.catch(() => {
				cachedPromise = undefined;
			});
		}

		return cachedPromise;
	};
};
