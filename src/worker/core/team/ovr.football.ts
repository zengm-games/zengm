import type { PrimaryPosition } from "../../../common/types.football.ts";
import type { DepthGroupConfig } from "./depthGroups.ts";
import ovrByPosFactory from "./ovrByPosFactory.ts";

// See analysis/team-ovr-football

const intercept = -86.54640888008547;

// minLength - number of players at this position who typically play in a game, barring injuries. These are the starters, the only players used in team ovr. Players beyond this count get decreasing weights, see getWeight in ovrByPosFactory.
const weights: Record<PrimaryPosition, number[]> = {
	QB: [0.12532827],
	RB: [0.05026595],
	TE: [0.01575013],
	WR: [0.03875859, 0.0255889, 0.0225721],
	OL: [0.0960952, 0.08972395, 0.08625102, 0.08229491, 0.06087159],
	CB: [0.06117803, 0.05999902],
	S: [0.04259323, 0.03714586],
	LB: [0.06662287, 0.04751449],
	DL: [0.14884036, 0.10259512, 0.09146753, 0.03329344],
	K: [0.03444709],
	P: [0.01899517],
};

const scale = (predictedMOV: number) => {
	// Translate from -10/10 to 0/100 scale
	const rawOVR = (predictedMOV * 100) / 20 + 42;
	return Math.round(rawOVR);
};

// Roster composition shows 3 LB starters, like the depth chart's 4-3 base defense, even though team ovr was fit with only 2. The third LB's weight is extrapolated by getWeight like any other bench player.
const depthGroupsByPos: Partial<Record<PrimaryPosition, DepthGroupConfig[]>> = {
	LB: [{ type: "starters", numPlayers: 3 }],
};

const { getDepths, getReplacementValues, ovr, prepareWholeRoster } =
	ovrByPosFactory(weights, intercept, scale, { depthGroupsByPos });
export { getDepths, getReplacementValues, ovr, prepareWholeRoster };
