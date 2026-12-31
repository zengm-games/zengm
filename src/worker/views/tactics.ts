import { COMPOSITE_WEIGHTS } from "../../common/constants.ts";
import {
	PLAY_PRESETS,
	PLAYER_ROLES,
	normalizeTeamTactics,
} from "../../common/tactics.ts";
import { last } from "../../common/utils.ts";
import type { UpdateEvents } from "../../common/types.ts";
import { player } from "../core/index.ts";
import { autoTacticsForRoster } from "../core/team/autoTactics.ts";
import { idb } from "../db/index.ts";
import { g } from "../util/index.ts";

const updateTactics = async (
	_inputs: unknown,
	updateEvents: UpdateEvents,
	prevData: any,
) => {
	if (
		updateEvents.includes("firstRun") ||
		updateEvents.includes("team") ||
		updateEvents.includes("playerMovement") ||
		updateEvents.includes("gameAttributes")
	) {
		const tid = g.get("userTid");
		const t = await idb.cache.teams.get(tid);
		if (!t) {
			return;
		}
		const dbPlayers = await idb.cache.players.indexGetAll("playersByTid", tid);
		dbPlayers.sort((a, b) => a.rosterOrder - b.rosterOrder || a.pid - b.pid);

		const roster = dbPlayers.map((p) => {
			const rating = last(p.ratings);
			const compositeRating: Record<string, number> = {};
			for (const [key, weightInfo] of Object.entries(COMPOSITE_WEIGHTS)) {
				compositeRating[key] = player.compositeRating(
					rating,
					weightInfo.ratings,
					weightInfo.weights,
					false,
				);
			}
			return {
				pid: p.pid,
				name: `${p.firstName} ${p.lastName}`,
				pos: rating.pos,
				ovr: rating.ovr,
				compositeRating,
			};
		});

		return {
			tid,
			abbrev: t.abbrev,
			name: `${t.region} ${t.name}`,
			tactics: normalizeTeamTactics(t.tactics),
			suggested: autoTacticsForRoster(roster),
			players: roster.map(({ pid, name, pos, ovr }) => ({
				pid,
				name,
				pos,
				ovr,
			})),
			engineMode: g.get("zengm2d"),
			presets: PLAY_PRESETS,
			roles: PLAYER_ROLES,
		};
	}
};

export default updateTactics;
