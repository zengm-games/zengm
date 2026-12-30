/**
 * Who gets the rebound? Everybody gets some that just bounce to them (luck). Besides that, each point of rebounding multiplies how many a player gets by the same amount, no matter how good he already is (skill). So the best rebounders really stand out, like in the NBA, and there's always room to be better.
 *
 * Skill matters more for offensive rebounds, because often only one or two players even try to get those. All of these are fit to how NBA players' rebounds are distributed.
 */
const REBOUNDER_INFO = {
	orb: { luck: 0.65, skill: 19 },
	drb: { luck: 0.45, skill: 9 },
};

/**
 * Relative probability of getting the rebound, compared to teammates on the court.
 *
 * @param rebounding Rebounding composite rating.
 */
export const getRebounderWeight = (
	rebounding: number,
	type: keyof typeof REBOUNDER_INFO,
) => {
	const { luck, skill } = REBOUNDER_INFO[type];
	return luck + Math.exp(skill * (rebounding - 0.5));
};
