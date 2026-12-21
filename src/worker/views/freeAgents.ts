import { PHASE, PLAYER } from "../../common/constants.ts";
import type { FlatContractInfo, Phase, Player } from "../../common/types.ts";
import { defineView } from "../util/defineView.ts";
import { groupByUnique, orderBy } from "../../common/utils.ts";
import { player, team } from "../core/index.ts";
import { idb } from "../db/index.ts";
import { g } from "../util/index.ts";
import addFirstNameShort from "../util/addFirstNameShort.ts";
import { AbbrevsCache } from "../util/AbbrevsCache.ts";
import { bySport } from "../../common/sportFunctions.ts";
import type { RouteParams } from "../../ui/router/types.ts";
import { helpers } from "../util/index.ts";
import { validateSeason } from "../util/processInputs.ts";

const processInputs = (params: RouteParams<"freeAgents">) => {
	if (g.get("phase") === PHASE.RESIGN_PLAYERS) {
		return {
			redirectUrl: helpers.leagueUrl(["negotiation"]),
		};
	}

	let season: number | "current";
	if (params.season && params.season !== "current") {
		season = validateSeason(params.season);
	} else {
		season = "current";
	}

	let type: "available" | "signed" | "both";
	if (season !== "current") {
		// If this is a previous season, force type to be "both" because "available" will be none and "both" looks better when switching to current season than "signed"
		type = "both";
	} else if (params.type === "signed") {
		type = "signed";
	} else if (params.type === "both") {
		type = "both";
	} else {
		type = "available";
	}

	return {
		season,
		type,
	};
};

// Call this after player.formatAll, with the raw player objects that were passed to player.formatAll. getContractAmount can override the contract amount used for each player's mood
export const addMood = async <T extends { pid: number }>(
	players: T[],
	playersRaw: Player[],
	getContract?: (p: T) => FlatContractInfo,
) => {
	const playersRawByPid = groupByUnique(playersRaw, "pid");

	const output: (T & {
		mood: Awaited<ReturnType<(typeof player)["moodInfos"]>>;
	})[] = [];
	for (const p of players) {
		const pRaw = playersRawByPid[p.pid];
		if (!pRaw) {
			throw new Error(`Raw player not found for pid ${p.pid}`);
		}

		output.push({
			...p,
			mood: await player.moodInfos(pRaw, {
				contract: getContract?.(p),
			}),
		});
	}

	return output;
};

export const FREE_AGENT_STATS = bySport({
	baseball: ["gp", "keyStats", "war"],
	basketball: ["min", "pts", "trb", "ast", "per"],
	football: ["gp", "keyStats", "av"],
	hockey: ["gp", "keyStats", "ops", "dps", "ps"],
} as const);

const isSeason = (
	freeAgencySeason: number,
	toCheck: {
		season: number;
		phase: Phase;
	},
) => {
	return (
		(toCheck.season === freeAgencySeason && toCheck.phase >= PHASE.PLAYOFFS) ||
		(toCheck.season === freeAgencySeason + 1 && toCheck.phase < PHASE.PLAYOFFS)
	);
};

export type FreeAgentTransaction = Extract<
	NonNullable<Player["transactions"]>[number],
	{ type: "freeAgent" }
>;

// Last team the player played a game for before becoming a free agent, from his stats rows, since releases and expired contracts are not stored as transactions. For a player who was already signed, only stats rows from before his signing are considered. Undefined if he never played a game, like an undrafted player.
const getPrevTeamStatsRow = (
	p: Player,
	freeAgentTransaction: FreeAgentTransaction | undefined,
) => {
	let prevStatsRow;
	for (const ps of p.stats) {
		if (freeAgentTransaction) {
			const { season, phase, tid } = freeAgentTransaction;
			if (ps.season > season) {
				break;
			}

			// Signed during the regular season, so a row from that season might be from after the signing, either for the signing team or from the playoffs
			if (
				ps.season === season &&
				phase < PHASE.PLAYOFFS &&
				(ps.playoffs || ps.tid === tid)
			) {
				break;
			}
		}

		prevStatsRow = ps;
	}

	if (prevStatsRow) {
		return {
			season: prevStatsRow.season,
			tid: prevStatsRow.tid,
		};
	}
};

const getPlayers = async (
	season: number | "current",
	freeAgencySeason: number,
	type: "both" | "available" | "signed",
) => {
	let available: Player[] = [];
	let signed: Player[] = [];
	let user: Player[] = [];

	if (season === "current") {
		user = await idb.cache.players.indexGetAll(
			"playersByTid",
			g.get("userTid"),
		);

		if (type !== "signed") {
			available = await idb.cache.players.indexGetAll(
				"playersByTid",
				PLAYER.FREE_AGENT,
			);
		}

		if (type !== "available") {
			signed = await idb.cache.players.getAll();
		}

		if (type === "both") {
			// Ensure players don't appear both available and signed, like they were signed and then released again
			const availablePids = new Set(available.map((p) => p.pid));
			signed = signed.filter((p) => !availablePids.has(p.pid));
		}
	} else {
		if (type !== "available") {
			signed = await idb.merged.players.getAll({ activeSeason: season });
		}
	}

	const signedWithTransactions: {
		p: Player;
		freeAgentTransaction: FreeAgentTransaction;
	}[] = [];
	for (const p of signed) {
		const freeAgentTransaction = p.transactions?.findLast(
			(row): row is FreeAgentTransaction =>
				row.type === "freeAgent" && isSeason(freeAgencySeason, row),
		);
		if (freeAgentTransaction) {
			signedWithTransactions.push({ p, freeAgentTransaction });
		}
	}

	return {
		available,
		signed: signedWithTransactions,
		user,
	};
};

export default defineView({
	id: "freeAgents",
	processInputs,
	load: async ({ inputs: { season, type }, updateEvents, prevInputs }) => {
		if (
			updateEvents.has("firstRun") ||
			season === "current" ||
			(updateEvents.has("newPhase") && g.get("phase") === PHASE.FREE_AGENCY) ||
			season !== prevInputs?.season ||
			type !== prevInputs?.type
		) {
			const userTid = g.get("userTid");

			let freeAgencySeason;
			if (season === "current") {
				if (g.get("phase") >= PHASE.PLAYOFFS) {
					freeAgencySeason = g.get("season");
				} else {
					freeAgencySeason = g.get("season") - 1;
				}
			} else {
				// Starting free agency in season, up until right before free agency in season + 1
				freeAgencySeason = season;
			}

			const payroll = await team.getPayroll(userTid);
			const playersByType = await getPlayers(season, freeAgencySeason, type);
			const capSpace = (g.get("salaryCap") - payroll) / 1000;

			const getPlayersFiltered = (players: Player[]) =>
				player.formatAll(players, {
					attrs: [
						"pid",
						"name",
						"firstName",
						"lastName",
						"tid",
						"age",
						"contract",
						"injury",
						"watch",
						"jerseyNumber",
						"draft",
					],
					ratings: ["ovr", "pot", "skills", "pos"],
					stats: FREE_AGENT_STATS,
					season: season === "current" ? g.get("season") : freeAgencySeason,
					showNoStats: true,
					showRookies: true,
					fuzz: true,
					oldStats: true,
					mergeStats: "totOnly",
				});

			const prevTeamStatsRowsByPid = new Map<
				number,
				ReturnType<typeof getPrevTeamStatsRow>
			>();
			for (const p of playersByType.available) {
				prevTeamStatsRowsByPid.set(p.pid, getPrevTeamStatsRow(p, undefined));
			}
			for (const { p, freeAgentTransaction } of playersByType.signed) {
				prevTeamStatsRowsByPid.set(
					p.pid,
					getPrevTeamStatsRow(p, freeAgentTransaction),
				);
			}

			const abbrevsCache = new AbbrevsCache();
			for (const statsRow of prevTeamStatsRowsByPid.values()) {
				if (statsRow) {
					abbrevsCache.add(statsRow.season, statsRow.tid);
				}
			}
			for (const { freeAgentTransaction } of playersByType.signed) {
				// + 1 because it should consider abbrevs from the next game actually played, which will be the following calendar year after free agency starts
				abbrevsCache.add(freeAgencySeason + 1, freeAgentTransaction.tid);
			}
			await abbrevsCache.load();

			const getPrevTeam = (pid: number) => {
				const statsRow = prevTeamStatsRowsByPid.get(pid);
				if (statsRow) {
					return {
						...statsRow,
						abbrev: abbrevsCache.get(statsRow.season, statsRow.tid),
					};
				}
			};

			const availablePlayers = (
				await addMood(
					await getPlayersFiltered(playersByType.available),
					playersByType.available,
				)
			).map((p) => ({
				...p,
				freeAgentType: "available" as const,
				prevTeam: getPrevTeam(p.pid),
			}));

			const signedByPid = groupByUnique(
				playersByType.signed,
				(row) => row.p.pid,
			);

			const signedPlayers = (
				await getPlayersFiltered(playersByType.signed.map((row) => row.p))
			).map((p) => {
				const row = signedByPid[p.pid];
				if (!row) {
					throw new Error(`Signed player not found for pid ${p.pid}`);
				}
				const freeAgentTransaction: FreeAgentTransaction & { abbrev: string } =
					{
						...row.freeAgentTransaction,
						abbrev: abbrevsCache.get(
							freeAgencySeason + 1,
							row.freeAgentTransaction.tid,
						),
					};
				return {
					...p,
					freeAgentType: "signed" as const,
					freeAgentTransaction,
					prevTeam: getPrevTeam(p.pid),
				};
			});

			let players = addFirstNameShort([...availablePlayers, ...signedPlayers]);

			// Apply contract
			for (const p of players) {
				if (p.freeAgentType === "available") {
					p.contract.amount = p.mood.user.contractAmount / 1000;
				} else {
					let event;
					if (p.freeAgentTransaction.eid !== undefined) {
						event = await idb.merged.events.get(p.freeAgentTransaction.eid);
					}
					if (event && event.type === "freeAgent" && event.contract) {
						p.contract = {
							amount: event.contract.amount / 1000,
							exp: event.contract.exp,
						};
					} else {
						p.contract = {
							amount: 0,
							exp: p.freeAgentTransaction.season,
						};
					}
				}
			}

			// Default sort, used for the compare players link
			players = orderBy(players, (p) => p.contract.amount, "desc");

			const userPlayers = await player.formatAll(playersByType.user, {
				attrs: [],
				ratings: ["pos"],
				stats: [],
				season: g.get("season"),
			});

			return {
				capSpace,
				challengeNoFreeAgents: g.get("challengeNoFreeAgents"),
				freeAgencySeason,
				numRosterSpots: g.get("maxRosterSize") - playersByType.user.length,
				payroll: payroll / 1000,
				players,
				season,
				stats: FREE_AGENT_STATS,
				type,
				userPlayers,
			};
		}
	},
});
