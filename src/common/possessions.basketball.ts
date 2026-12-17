const POSS_STATS = [
	"fg",
	"fga",
	"fta",
	"orb",
	"drb",
	"tov",
	"oppFg",
	"oppFga",
	"oppFta",
	"oppOrb",
	"oppDrb",
	"oppTov",
] as const;

const ratio = (numerator: number, denominator: number) =>
	denominator > 0 ? numerator / denominator : 0;

// Possessions estimate for team stats, from https://www.basketball-reference.com/about/glossary.html#poss
// undefined if some needed stat was not tracked, like in old seasons
export const possessions = (
	ts: Partial<Record<(typeof POSS_STATS)[number], number>>,
): number | undefined => {
	const {
		fg,
		fga,
		fta,
		orb,
		drb,
		tov,
		oppFg,
		oppFga,
		oppFta,
		oppOrb,
		oppDrb,
		oppTov,
	} = ts;
	if (
		fg === undefined ||
		fga === undefined ||
		fta === undefined ||
		orb === undefined ||
		drb === undefined ||
		tov === undefined ||
		oppFg === undefined ||
		oppFga === undefined ||
		oppFta === undefined ||
		oppOrb === undefined ||
		oppDrb === undefined ||
		oppTov === undefined
	) {
		return undefined;
	}

	return (
		0.5 *
		(fga +
			0.4 * fta -
			1.07 * ratio(orb, orb + oppDrb) * (fga - fg) +
			tov +
			(oppFga +
				0.4 * oppFta -
				1.07 * ratio(oppOrb, oppOrb + drb) * (oppFga - oppFg) +
				oppTov))
	);
};
