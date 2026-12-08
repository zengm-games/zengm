import { PHASE } from "../../../common/constants.ts";
import { g } from "../../util/index.ts";

// Any phase where a draft (regular, fantasy, or expansion) can be in progress
export const isDraftPhase = () => {
	const phase = g.get("phase");
	return (
		phase === PHASE.DRAFT ||
		phase === PHASE.FANTASY_DRAFT ||
		phase === PHASE.EXPANSION_DRAFT
	);
};
