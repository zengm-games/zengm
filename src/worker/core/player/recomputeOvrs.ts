import { PLAYER } from "../../../common/constants.ts";
import { idb } from "../../db/index.ts";
import { local } from "../../util/index.ts";
import develop from "./develop.ts";
import updateValues from "./updateValues.ts";

/**
 * Update ovr and pot for all current players and draft prospects, when something besides their ratings changed. Past seasons stay the same.
 */
const recomputeOvrs = async () => {
	const players = await idb.cache.players.indexGetAll("playersByTid", [
		PLAYER.UNDRAFTED,
		Infinity,
	]);

	for (const p of players) {
		// 0 years, so ratings don't change
		await develop(p, 0);
	}

	// After all the ovrs are updated, because this depends on the average ovr in the league
	local.playerOvrMeanStdStale = true;
	for (const p of players) {
		await updateValues(p);
		await idb.cache.players.put(p);
	}
};

export default recomputeOvrs;
