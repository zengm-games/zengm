import { helpers } from "./helpers.ts";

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

type PossStat = (typeof POSS_STATS)[number];

const hasPossStats = (
	ts: Partial<Record<PossStat, number>>,
): ts is Record<PossStat, number> =>
	POSS_STATS.every((key) => ts[key] !== undefined);

// Possessions estimate for team stats, from https://www.basketball-reference.com/about/glossary.html#poss
// undefined if some needed stat was not tracked, like in old seasons
export const possessions = (
	ts: Partial<Record<PossStat, number>>,
): number | undefined => {
	if (!hasPossStats(ts)) {
		return undefined;
	}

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
	return (
		0.5 *
		(fga +
			0.4 * fta -
			1.07 * helpers.ratio(orb, orb + oppDrb) * (fga - fg) +
			tov +
			(oppFga +
				0.4 * oppFta -
				1.07 * helpers.ratio(oppOrb, oppOrb + drb) * (oppFga - oppFg) +
				oppTov))
	);
};
