export const SPORTS = ["basketball"] as const;
export type Sport = (typeof SPORTS)[number];

export const getSport = (): Sport => {
	const sport = process.env.SPORT;
	if (sport === undefined || sport === "basketball") {
		return "basketball";
	}
	throw new Error(`Invalid SPORT: ${sport}`);
};
