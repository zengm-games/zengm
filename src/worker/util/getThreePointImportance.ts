import { defaultGameAttributes } from "../../common/defaultGameAttributes.ts";
import g from "./g.ts";
import helpers from "./helpers.ts";

/**
 * How much do 3 pointers matter in this league? From 0 (no 3 point line, or nobody uses it) to 1 (default settings, or even more 3s than that). Basketball only.
 */
export const getThreePointImportance = () => {
	// Settings might not be loaded yet, like when creating a new league
	const [threePointers, threePointTendencyFactor] = (
		["threePointers", "threePointTendencyFactor"] as const
	).map((key) =>
		Object.hasOwn(g, key) ? g.get(key) : defaultGameAttributes[key],
	) as [boolean, number];

	return threePointers ? helpers.bound(threePointTendencyFactor, 0, 1) : 0;
};
