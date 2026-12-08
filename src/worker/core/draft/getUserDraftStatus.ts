import type { Player } from "../../../common/types.ts";
import { g } from "../../util/index.ts";
import { canBeDrafted } from "./canBeDrafted.ts";
import getOrder from "./getOrder.ts";
import { isDraftPhase } from "./isDraftPhase.ts";

// undefined if p is not available in a draft that is currently in progress. Otherwise, says whether the user is on the clock and could draft p right now.
export const getUserDraftStatus = async (p: Player) => {
	if (!isDraftPhase() || !canBeDrafted(p)) {
		return;
	}

	const draftPicks = await getOrder();
	const nextPick = draftPicks[0];
	if (!nextPick) {
		return;
	}

	return {
		usersTurn: g.get("userTids").includes(nextPick.tid),
	};
};
