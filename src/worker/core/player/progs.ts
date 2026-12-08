import { PLAYER } from "../../../common/constants.ts";
import type { Player } from "../../../common/types.ts";
import { idb } from "../../db/index.ts";
import { g } from "../../util/index.ts";
import { DEFAULT_LEVEL } from "../../../common/budgetLevels.ts";
import getLevelLastThree from "../finances/getLevelLastThree.ts";
import develop from "./develop.ts";
import updateValues from "./updateValues.ts";

// Returns the ratings rows from before and after this season's progs, or undefined if this season's progs can't be changed. That requires the player to be active and to have exactly one ratings row this season (from the preseason progs, no injury rows after it) directly following a row from last season.
const getProgsRows = (p: Player) => {
	if (p.tid === PLAYER.RETIRED) {
		return;
	}

	const current = p.ratings.at(-1);
	const prev = p.ratings.at(-2);
	if (
		!current ||
		!prev ||
		current.locked ||
		current.season !== g.get("season") ||
		prev.season !== g.get("season") - 1
	) {
		return;
	}

	return { current, prev };
};

export const canChangeProgs = (p: Player) => getProgsRows(p) !== undefined;

// Same as what is used for progs in newPhasePreseason
const getCoachingLevel = async (tid: number) => {
	if (tid < 0) {
		return DEFAULT_LEVEL;
	}

	const t = await idb.cache.teams.get(tid);
	if (!t) {
		return DEFAULT_LEVEL;
	}

	const season = g.get("season");
	const teamSeasons = await idb.merged.teamSeasons.getAll({
		tid,
		seasons: [season - 3, season - 1],
	});

	return getLevelLastThree("coaching", { t, teamSeasons });
};

// Reroll redoes this season's progs from last season's ratings, clear sets this season's ratings equal to last season's ratings
export const changeProgs = async (p: Player, type: "reroll" | "clear") => {
	const rows = getProgsRows(p);
	if (!rows) {
		throw new Error("Progs can't be changed for this player");
	}
	const { current, prev } = rows;

	// Like addRatingsRow, but keeping the current row's fuzz, since that already accounts for this season's scouting
	p.ratings[p.ratings.length - 1] = {
		...prev,
		season: current.season,
		fuzz: current.fuzz,
		injuryIndex: undefined,
	};

	// develop can change weight in football, but changing progs should only affect ratings
	const weight = p.weight;

	if (type === "reroll") {
		await develop(p, 1, false, await getCoachingLevel(p.tid));
	} else {
		// 0 years just updates ovr/pot/pos/skills
		await develop(p, 0);
	}

	p.weight = weight;

	await updateValues(p);
};
