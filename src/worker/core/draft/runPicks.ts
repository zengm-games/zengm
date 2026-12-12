import { DRAFT_BY_TEAM_OVR, PHASE, PLAYER } from "../../../common/constants.ts";
import afterPicks from "./afterPicks.ts";
import { canBeDrafted } from "./canBeDrafted.ts";
import getOrder from "./getOrder.ts";
import { selectPlayer } from "./selectPlayer.ts";
import { idb } from "../../db/index.ts";
import { g, local, lock } from "../../util/index.ts";
import type {
	Conditions,
	Player,
	PlayerWithoutKey,
} from "../../../common/types.ts";
import { player, team } from "../index.ts";
import { last } from "../../../common/utils.ts";
import { choice } from "../../../common/random.ts";
import { prepareWholeRoster } from "../team/ovr.ts";

export const getTeamOvrDiffs = (
	teamPlayers: PlayerWithoutKey[],
	players: PlayerWithoutKey[],
) => {
	if (!DRAFT_BY_TEAM_OVR) {
		return [];
	}

	const teamPlayers2 = teamPlayers.map((p) => {
		const ratings = last(p.ratings);
		return {
			injury: p.injury,
			value: p.value,
			ratings: {
				ovr: player.fuzzRating(ratings.ovr, ratings.fuzz),
				ovrs: player.fuzzOvrs(ratings.ovrs, ratings.fuzz),
				pos: ratings.pos,
			},
		};
	});

	const prepared = prepareWholeRoster?.(teamPlayers2);
	const baseline =
		prepared?.baseline ??
		team.ovr(teamPlayers2, {
			depth: "all",
			useValue: true,
		});

	return players.map((p) => {
		const ratings = last(p.ratings);
		const p2 = {
			injury: p.injury,
			value: p.value,
			ratings: {
				ovr: player.fuzzRating(ratings.ovr, ratings.fuzz),
				ovrs: player.fuzzOvrs(ratings.ovrs, ratings.fuzz),
				pos: ratings.pos,
			},
		};
		const newOvr =
			prepared?.withPlayer(p2) ??
			team.ovr([...teamPlayers2, p2], {
				depth: "all",
				useValue: true,
			});

		return newOvr - baseline;
	});
};

/**
 * Simulate draft picks until it's the user's turn or the draft is over.
 *
 * This could be made faster by passing a transaction around, so all the writes for all the picks are done in one transaction. But when calling selectPlayer elsewhere (i.e. in testing or in response to the user's pick), it needs to be sure that the transaction is complete before continuing. So I would need to create a special case there to account for it. Given that this isn't really *that* slow now, that probably isn't worth the complexity. Although... team.rosterAutoSort does precisely this... so maybe it would be a good idea...
 *
 * @memberOf core.draft
 * @param {boolean} onlyOne If true, only do one pick. If false, do all picks until the user's next pick. Default false.
 * @return {Promise.[Array.<Object>, Array.<number>]} Resolves to an array of player IDs who were drafted during this function call, in order.
 */
const runPicks = async (
	action:
		| {
				type: "onePick" | "untilYourNextPick" | "untilEnd";
		  }
		| {
				type: "untilPick";
				dpid: number;
		  },
	conditions?: Conditions,
) => {
	if (lock.get("drafting")) {
		return [];
	}

	const pids: number[] = [];
	let draftPicks: Awaited<ReturnType<typeof getOrder>> = [];

	await lock.set("drafting", true);
	try {
		draftPicks = await getOrder();

		const expansionDraft = g.get("expansionDraft");

		let playersAll: Player[];
		if (g.get("phase") === PHASE.FANTASY_DRAFT) {
			playersAll = await idb.cache.players.indexGetAll(
				"playersByTid",
				PLAYER.UNDRAFTED,
			);
		} else if (expansionDraft.phase === "draft") {
			playersAll = (
				await idb.cache.players.indexGetAll("playersByTid", [0, Infinity])
			).filter(canBeDrafted);
		} else {
			playersAll = (
				await idb.cache.players.indexGetAll("playersByDraftYearRetiredYear", [
					[g.get("season")],
					[g.get("season"), Infinity],
				])
			).filter(canBeDrafted);
		}
		playersAll.sort((a, b) => b.value - a.value);

		// This will actually draft "untilUserOrEnd"
		const autoSelectPlayer = async (): Promise<void> => {
			if (draftPicks[0]) {
				const expansionDraft2 = g.get("expansionDraft"); // Get again, might have changed
				if (
					expansionDraft2.phase === "draft" &&
					expansionDraft2.numPerTeam !== undefined
				) {
					// Keep logic in sync with draft.ts
					const tidsOverLimit: number[] = [];
					for (const [tidString, numPerTeam] of Object.entries(
						expansionDraft2.numPerTeamDrafted,
					)) {
						if (numPerTeam >= expansionDraft2.numPerTeam) {
							const tid = Number.parseInt(tidString);
							tidsOverLimit.push(tid);
						}
					}
					if (tidsOverLimit.length > 0) {
						playersAll = playersAll.filter(
							(p) => !tidsOverLimit.includes(p.tid),
						);
					}
				}

				// If there are no players, delete the rest of the picks and draft is done
				if (playersAll.length === 0) {
					for (const dp of draftPicks) {
						await idb.cache.draftPicks.delete(dp.dpid);
					}
					draftPicks = await getOrder();
					return;
				}

				const dp = draftPicks[0];

				const singleUserPickInSpectatorMode =
					g.get("spectator") && action.type === "onePick";
				const pauseForUserPick =
					g.get("userTids").includes(dp.tid) &&
					!local.autoPlayUntil &&
					!singleUserPickInSpectatorMode &&
					action.type !== "untilEnd" &&
					action.type !== "untilPick";

				const pauseForDpid =
					action.type === "untilPick" && dp.dpid === action.dpid;

				if (pauseForUserPick || pauseForDpid) {
					return;
				}

				draftPicks.shift();

				const teamPlayers = await idb.cache.players.indexGetAll(
					"playersByTid",
					dp.tid,
				);
				const teamOvrDiffs = getTeamOvrDiffs(teamPlayers, playersAll);

				const score = (p: Player, i: number) => {
					if (DRAFT_BY_TEAM_OVR) {
						return (teamOvrDiffs[i]! + 0.05 * p.value) ** 40;
					}

					return p.value ** 69;
				};
				/*let sum = 0;
			for (const p of playersAll) {
				sum += score(p);
			}
			for (let i = 0; i < playersAll.length; i++) {
				const p = playersAll[i];
				console.log(p.firstName, p.lastName, teamOvrDiffs[i], 0.05 * p.value, score(p) / sum);
			}
			console.log(sum);*/

				const selection = choice(playersAll, score);

				const pid = selection.pid;
				await selectPlayer(dp, pid);
				pids.push(pid);
				playersAll = playersAll.filter((p) => p !== selection); // Delete from the list of undrafted players

				if (action.type !== "onePick") {
					return autoSelectPlayer();
				}
			}
		};

		await autoSelectPlayer();
	} finally {
		await lock.set("drafting", false);
	}

	// Called after either the draft is over or it's the user's pick
	await afterPicks(draftPicks.length === 0, conditions);
	return pids;
};

export default runPicks;
