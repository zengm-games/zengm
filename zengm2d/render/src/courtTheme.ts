/** Dimensions logiques du terrain, en metres (identiques au moteur headless). */
export const COURT = {
	length: 28.65,
	width: 15.24,
	hoopInset: 1.575,
	threePointRadius: 7.24,
	paintWidth: 4.9,
	paintDepth: 5.8,
	centerCircle: 1.8,
	rimHeight: 3.05,
} as const;

export type CourtMetrics = typeof COURT;
