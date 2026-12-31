type SkillWeightInfo = {
	// Anybody gets some just by being in the right place, no matter how bad he is. This is how much, when somebody with a rating of 0.5 gets about 1 more from skill.
	luck: number;

	// How much does getting better matter, for players who are far below slowDown?
	skill: number;

	// Above this rating, getting better matters half as much
	slowDown: number;
};

/**
 * Relative probability of a player getting a rebound or an assist, compared to teammates on the court.
 *
 * Each point of his rating multiplies how much he gets by the same amount, but for good players it's a smaller amount. One player can only be near so many rebounds, or make so many of his team's passes. Without that, somebody a bit better than the best players in the NBA would already be far beyond any record. But there's no limit, so somebody with a rating of 1 still is.
 *
 * @param rating Composite rating.
 */
export const getSkillWeight = (
	rating: number,
	{ luck, skill, slowDown }: SkillWeightInfo,
) =>
	luck +
	Math.exp(skill * (rating - 0.5)) /
		Math.sqrt(1 + Math.exp(skill * (rating - slowDown)));
