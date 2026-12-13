import { PLAYER } from "../../../common/constants.ts";
import type { Player } from "../../../common/types.ts";
import { idb } from "../../db/index.ts";
import { g, local } from "../../util/index.ts";
import { DEFAULT_LEVEL } from "../../../common/budgetLevels.ts";
import getLevelLastThree from "../finances/getLevelLastThree.ts";
import setGameAttributes from "../league/setGameAttributes.ts";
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

type ProgsChangeType = "reroll" | "clear";

// Reroll redoes this season's progs from last season's ratings, clear sets this season's ratings equal to last season's ratings. Call updateValues after this.
const changeRatings = async (
	p: Player,
	{ current, prev }: NonNullable<ReturnType<typeof getProgsRows>>,
	type: ProgsChangeType,
	coachingLevel: number,
) => {
	// Like addRatingsRow, but keeping the current row's fuzz, since that already accounts for this season's scouting
	p.ratings[p.ratings.length - 1] = {
		...prev,
		season: current.season,
		fuzz: current.fuzz,
		injuryIndex: undefined,

		// Flag both reroll and clear, as an audit log for multiplayer leagues. This also replaces any flag copied from last season's row.
		progsRerolled: true,
	};

	// develop can change weight in football, but changing progs should only affect ratings
	const weight = p.weight;

	if (type === "reroll") {
		await develop(p, 1, false, coachingLevel);
	} else {
		// 0 years just updates ovr/pot/pos/skills
		await develop(p, 0);
	}

	p.weight = weight;
};

// Audit log for multiplayer leagues, see numProgRerolls in defaultGameAttributes. Counts both rerolls and clears.
const recordProgsChange = async () => {
	await setGameAttributes({
		numProgRerolls: g.get("numProgRerolls") + 1,
	});
};

export const changeProgs = async (p: Player, type: ProgsChangeType) => {
	const rows = getProgsRows(p);
	if (!rows) {
		throw new Error("Progs can't be changed for this player");
	}

	await changeRatings(p, rows, type, await getCoachingLevel(p.tid));
	await updateValues(p);

	await recordProgsChange();
};

// Change progs for every player on a team (or every player in the league, if tid is undefined) where that's possible, and return the players that changed
export const changeProgsBulk = async ({
	tid,
	type,
}: {
	tid: number | undefined;
	type: ProgsChangeType;
}) => {
	const players =
		tid === undefined
			? await idb.cache.players.getAll()
			: await idb.cache.players.indexGetAll("playersByTid", tid);

	const coachingLevels = new Map<number, number>();

	const playersChanged: Player[] = [];
	for (const p of players) {
		const rows = getProgsRows(p);
		if (!rows) {
			continue;
		}

		let coachingLevel = coachingLevels.get(p.tid);
		if (coachingLevel === undefined) {
			coachingLevel = await getCoachingLevel(p.tid);
			coachingLevels.set(p.tid, coachingLevel);
		}

		await changeRatings(p, rows, type, coachingLevel);
		playersChanged.push(p);
	}

	// Like newPhasePreseason, update player values after the new ovr mean/std is calculated
	local.playerOvrMeanStdStale = true;
	for (const p of playersChanged) {
		await updateValues(p);
	}

	if (playersChanged.length > 0) {
		await recordProgsChange();
	}

	return playersChanged;
};
