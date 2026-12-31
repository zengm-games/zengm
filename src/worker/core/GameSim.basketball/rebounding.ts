import { getSkillWeight } from "./skillWeight.ts";

/**
 * Who gets the rebound? Skill matters more for offensive rebounds, because often only one or two players even try to get those. All of these are fit to how NBA players' rebounds are distributed.
 */
const REBOUNDER_INFO = {
	orb: { luck: 0.2, skill: 15, slowDown: 0.57 },
	drb: { luck: 0.3, skill: 9.5, slowDown: 0.53 },
};

/**
 * Relative probability of getting the rebound, compared to teammates on the court.
 *
 * @param rebounding Rebounding composite rating.
 */
export const getRebounderWeight = (
	rebounding: number,
	type: keyof typeof REBOUNDER_INFO,
) => getSkillWeight(rebounding, REBOUNDER_INFO[type]);
