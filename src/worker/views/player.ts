import {
	PLAYER,
	PLAYER_GAME_STATS,
	PLAYER_STATS_TABLES,
	RATINGS,
	getPlayerStatsTableStats,
	PLAYER_SUMMARY,
	DEFAULT_JERSEY,
} from "../../common/constants.ts";
import { draft, player } from "../core/index.ts";
import { idb } from "../db/index.ts";
import { g, helpers } from "../util/index.ts";
import type {
	CareerStatsScaledOptions,
	MenuItemHeader,
	MenuItemLink,
	Player,
	PlayerAwardBuiltIn,
	PlayerStatAttr,
	PlayerAwardSimple,
} from "../../common/types.ts";
import { defineView, keepType } from "../util/defineView.ts";
import { last, orderBy } from "../../common/utils.ts";
import { formatEventText } from "../util/formatEventText.ts";
import { upgradeFace } from "../util/face.ts";
import { choice } from "../../common/random.ts";
import { getTeamColors } from "../util/getTeamColors.ts";
import { getTeamInfoBySeason } from "../util/getTeamInfoBySeason.ts";
import { processPlayersHallOfFame } from "../util/processPlayersHallOfFame.ts";
import { getGroupPrefix } from "../core/awards/prefixes.ts";
import getWinner from "../../common/getWinner.ts";
import { isSport } from "../../common/sportFunctions.ts";
import { processPlayerStats } from "../util/processPlayerStats.ts";
import type { LeagueUrlParts } from "../../ui/router/types.ts";
import type { RouteParams } from "../../ui/router/types.ts";

export const processInputs = (
	params: RouteParams<"player"> | RouteParams<"relatives">,
) => {
	return {
		pid: params.pid !== undefined ? Number.parseInt(params.pid) : undefined,
	};
};

export const getPlayerProfileStats = () => {
	const stats = new Set<PlayerStatAttr>();
	for (const info of Object.values(PLAYER_STATS_TABLES)) {
		for (const stat of getPlayerStatsTableStats(info.stats)) {
			stats.add(stat);
		}
	}

	return Array.from(stats);
};

// Keyed by stats table
const getCareerStatsScaledOptions = () => {
	const options: Record<string, CareerStatsScaledOptions> = {};
	for (const [key, info] of Object.entries(PLAYER_STATS_TABLES)) {
		if (info.scaledCareer) {
			options[key] = {
				gamesStats: info.scaledCareer.gamesStats,
				fullSeasonGames:
					info.scaledCareer.fullSeasonFraction * g.get("numGames"),
			};
		}
	}

	return options;
};

export type PlayerAwardBuiltInWithPrefix = PlayerAwardBuiltIn & {
	groupPrefix?: string;
};

export const getPlayer = async <
	SeasonRange extends [number, number] | undefined = undefined,
>(
	pRaw: Player,
	seasonRange?: SeasonRange,
) => {
	const stats = getPlayerProfileStats();

	const p = await player.format(pRaw, {
		attrs: [
			"pid",
			"name",
			"tid",
			"abbrev",
			"age",
			"ageAtDeath",
			"hgt",
			"weight",
			"born",
			"diedYear",
			"contract",
			"draft",
			"draftAbbrev",
			"face",
			"injury",
			"injuries",
			"salaries",
			"salariesTotal",
			"awards",
			"imgURL",
			"watch",
			"college",
			"relatives",
			"untradable",
			"jerseyNumber",
			"experience",
			"note",
			"srID",
		],
		ratings: [
			"season",
			"abbrev",
			"tid",
			"age",
			"ovr",
			"pot",
			...RATINGS,
			"skills",
			"pos",
			"injuryIndex",
			"godMode",
		],
		stats: ["season", "tid", "abbrev", "age", "jerseyNumber", ...stats],
		seasonType: ["regularSeason", "playoffs", "combined"],
		showRookies: true,
		fuzz: true,
		mergeStats: "totAndTeams",
		seasonRange,
		careerStatsByTeam: true,
		careerStatsScaled: getCareerStatsScaledOptions(),
	});

	if (!p) {
		return;
	}

	return {
		...p,

		// Filter out rows with no games played
		stats: p.stats.filter((row) => (row.gp ?? 0) > 0),

		// Handle prefixing awards
		awards: p.awards.map(
			(award): PlayerAwardSimple | PlayerAwardBuiltInWithPrefix => {
				if (award.type === undefined && award.group) {
					const { group, ...awardWithoutGroup } = award;
					return {
						...awardWithoutGroup,
						groupPrefix: getGroupPrefix(award, award.season),
					};
				}

				return award;
			},
		),
	};
};

export const getCommon = async (
	pid: number | undefined,
	season: number | undefined,
	view: "player" | "player_game_log",
) => {
	if (pid === undefined) {
		// https://stackoverflow.com/a/59923262/786644
		const returnValue = {
			type: "error" as const,
			errorMessage: "Player not found.",
		};
		return returnValue;
	}

	const pRaw = await idb.merged.players.get(pid);

	if (!pRaw) {
		// https://stackoverflow.com/a/59923262/786644
		const returnValue = {
			type: "error" as const,
			errorMessage: "Player not found.",
		};
		return returnValue;
	}

	await upgradeFace(pRaw);

	const pWithoutMood = await getPlayer(pRaw);

	if (!pWithoutMood) {
		// https://stackoverflow.com/a/59923262/786644
		const returnValue = {
			type: "error" as const,
			errorMessage: "Player not found.",
		};
		return returnValue;
	}

	const p = {
		...pWithoutMood,
		mood:
			pWithoutMood.tid !== PLAYER.RETIRED
				? await player.moodInfos(pRaw)
				: undefined,
	};

	// Account for extra free agent demands
	if (p.mood && p.tid === PLAYER.FREE_AGENT) {
		p.contract.amount = p.mood.user.contractAmount / 1000;
	}

	const willingToSign = !!(p.mood && p.mood.user && p.mood.user.willing);

	const draftStatus = await draft.getUserDraftStatus(pRaw);

	const canChangeProgs = player.canChangeProgs(pRaw);

	const retired = p.tid === PLAYER.RETIRED;

	let teamName = "";
	if (p.tid >= 0) {
		teamName = `${g.get("teamInfoCache")[p.tid]?.region} ${
			g.get("teamInfoCache")[p.tid]?.name
		}`;
	} else if (p.tid === PLAYER.FREE_AGENT) {
		teamName = "Free Agent";
	} else if (
		p.tid === PLAYER.UNDRAFTED ||
		p.tid === PLAYER.UNDRAFTED_FANTASY_TEMP
	) {
		teamName = "Draft Prospect";
	} else if (p.tid === PLAYER.RETIRED) {
		teamName = "Retired";
	}

	const teams = await idb.cache.teams.getAll();

	const jerseyNumberInfos: {
		number: string;
		start: number;
		end: number;
		t?: {
			tid: number;
			colors: [string, string, string];
			jersey?: string;
			name: string;
			region: string;
		};
		retiredIndex: number;
	}[] = [];
	let prevKey: string = "";
	for (const ps of p.stats) {
		const jerseyNumber = ps.jerseyNumber;
		if (jerseyNumber === undefined || ps.gp === 0 || ps.tid === PLAYER.TOT) {
			continue;
		}

		const ts = await getTeamInfoBySeason(ps.tid, ps.season);
		let t;
		if (ts && ts.colors && ts.name !== undefined && ts.region !== undefined) {
			t = {
				tid: ps.tid,
				colors: ts.colors,
				jersey: ts.jersey,
				name: ts.name,
				region: ts.region,
			};
		}

		// Don't include jersey in key, because it's not visible in the jersey number display
		const key = JSON.stringify([
			jerseyNumber,
			t?.tid,
			t?.colors?.map((x) => x.toUpperCase()),
			t?.name,
			t?.region,
		]);

		if (key === prevKey) {
			const prev = jerseyNumberInfos.at(-1)!;
			prev.end = ps.season;
		} else {
			const t2 = teams[ps.tid];
			const retiredIndex =
				t2?.retiredJerseyNumbers?.findIndex(
					(info) => info.pid === pid && info.number === jerseyNumber,
				) ?? -1;

			jerseyNumberInfos.push({
				number: jerseyNumber,
				start: ps.season,
				end: ps.season,
				t,
				retiredIndex,
			});
		}

		prevKey = key;
	}

	let teamColors;
	let teamJersey;
	let bestPos;
	if (p.tid === PLAYER.RETIRED) {
		const info = processPlayersHallOfFame([p])[0]!;
		const legacyTid = info.legacyTid;
		bestPos = info.bestPos;

		// Randomly pick a season that he played on this team, and use that for colors
		const teamJerseyNumberInfos = jerseyNumberInfos.filter(
			(info) => info.t && info.t.tid === legacyTid,
		);
		if (teamJerseyNumberInfos.length > 0) {
			const info = choice(teamJerseyNumberInfos);
			if (info.t) {
				teamColors = info.t.colors;
				teamJersey = info.t.jersey;
			}
		}
	} else {
		bestPos = last(p.ratings).pos;
	}
	if (teamColors === undefined) {
		teamColors = await getTeamColors(p.tid);
	}
	if (teamJersey === undefined) {
		teamJersey = (await idb.cache.teams.get(p.tid))?.jersey ?? DEFAULT_JERSEY;
	}

	// Quick links to other players...
	let customMenu: MenuItemHeader | undefined;
	let customMenuInfo:
		| {
				title: string;
				players: Player[];
		  }
		| undefined;
	if (p.tid >= 0) {
		// ...on same team

		customMenuInfo = {
			title: "Roster",
			players: await idb.cache.players.indexGetAll("playersByTid", p.tid),
		};
	} else if (p.tid === PLAYER.FREE_AGENT) {
		// ...also free agents

		customMenuInfo = {
			title: "Free Agents",
			players: await idb.cache.players.indexGetAll("playersByTid", p.tid),
		};
	} else if (p.tid === PLAYER.UNDRAFTED) {
		// ...in same draft class

		customMenuInfo = {
			title: "Draft Class",
			players: (
				await idb.cache.players.indexGetAll("playersByTid", p.tid)
			).filter((p2) => p2.draft.year === p.draft.year),
		};
	}

	if (customMenuInfo) {
		const children: MenuItemLink[] = orderBy(
			customMenuInfo.players,
			"value",
			"desc",
		).map((p2) => {
			const ratings = last(p2.ratings);

			const age = g.get("season") - p2.born.year;

			let description = `${age}yo`;

			if (!g.get("challengeNoRatings")) {
				const ovr = player.fuzzRating(ratings.ovr, ratings.fuzz);
				const pot = player.fuzzRating(ratings.pot, ratings.fuzz);

				description += `, ${ovr}/${pot}`;
			}

			const path: LeagueUrlParts =
				view === "player_game_log"
					? ["player_game_log", p2.pid, season]
					: ["player", p2.pid];

			return {
				type: "link",
				league: true,
				path,
				text: `${ratings.pos} ${p2.firstName} ${p2.lastName} (${description})`,
			};
		});

		customMenu = {
			type: "header",
			long: customMenuInfo.title,
			short: customMenuInfo.title,
			league: true,
			children,
		};
	}

	const statSummary = Object.values(PLAYER_SUMMARY);

	let statTablesKeys = Object.keys(PLAYER_STATS_TABLES);
	if (__SPORT === "baseball" && (bestPos === "SP" || bestPos === "RP")) {
		// Primarily a pitcher, so show pitching stats first - keep in sync with playerGameLog.ts
		statTablesKeys = statTablesKeys.map((key) => {
			if (key === "pitching") {
				return "batting";
			}

			if (key === "batting") {
				return "pitching";
			}

			return key;
		});
	}
	const statTables = statTablesKeys.map((key) => ({
		key,
		...PLAYER_STATS_TABLES[key]!,
	}));

	let teamURL;
	if (p.tid >= 0) {
		teamURL = helpers.leagueUrl(["roster", `${p.abbrev}_${p.tid}`]);
	} else if (p.tid === PLAYER.FREE_AGENT) {
		teamURL = helpers.leagueUrl(["free_agents"]);
	} else if (
		p.tid === PLAYER.UNDRAFTED ||
		p.tid === PLAYER.UNDRAFTED_FANTASY_TEMP
	) {
		teamURL = helpers.leagueUrl(["draft_scouting"]);
	}

	if (season !== undefined) {
		// The contract he had then, rather than his current one
		if (season !== g.get("season")) {
			p.contract = player.formatContractInSeason(pRaw, season);
		}

		// Age/experience
		if (p.stats.length > 0) {
			const offset = season - g.get("season");
			p.age = Math.max(0, p.age + offset);
			const offset2 = season - p.stats.at(-1)!.season;
			p.experience = Math.max(0, p.experience + offset2);

			// Jersey number
			const stats = p.stats.findLast(
				(row) => row.season === season && !row.playoffs && row.tid >= 0,
			);
			if (stats) {
				if (stats.jerseyNumber !== undefined) {
					p.jerseyNumber = stats.jerseyNumber;
				}

				const info = await getTeamInfoBySeason(stats.tid, stats.season);
				if (info) {
					teamName = `${info.region} ${info.name}`;
					teamColors = info.colors;
					teamJersey = info.jersey;
				}

				teamURL = helpers.leagueUrl([
					"roster",
					`${stats.abbrev}_${stats.tid}`,
					season,
				]);
			}
		}
	}

	let randomDebutsForeverPids;
	if (g.get("randomDebutsForever") !== undefined && p.srID !== undefined) {
		randomDebutsForeverPids = [];
		for await (const { value: p2 } of idb.league
			.transaction("players")
			.store.index("srID")
			.iterate(p.srID)) {
			randomDebutsForeverPids.push(p2.pid);
		}

		// No point showing if there are no other versions
		if (randomDebutsForeverPids.length === 1) {
			randomDebutsForeverPids = undefined;
		}
	}

	return {
		type: "normal" as const,
		bestPos,
		canChangeProgs,
		customMenu,
		draftStatus,
		jerseyNumberInfos,
		pRaw,
		pid,
		player: p,
		randomDebutsForeverPids,
		retired,
		statSummary,
		statTables,
		teamColors,
		teamJersey,
		teamName,
		teamURL,
		willingToSign,
	};
};

// Retired players don't change, so no need to update them except on playerMovement
const keepPrevOutput = {
	retired: keepType<boolean>(),
};

export default defineView({
	id: "player",
	processInputs,
	keepPrevOutput,
	load: async ({ inputs, updateEvents, prevInputs, prevOutput }) => {
		if (
			updateEvents.has("firstRun") ||
			updateEvents.has("playerMovement") ||
			!prevOutput.retired ||
			prevInputs?.pid !== inputs.pid
		) {
			const topStuff = await getCommon(inputs.pid, undefined, "player");

			if (topStuff.type === "error") {
				// https://stackoverflow.com/a/59923262/786644
				const returnValue = {
					errorMessage: topStuff.errorMessage,
				};
				return returnValue;
			}

			const p = topStuff.player;

			const eventsAll = orderBy(
				[
					...(await idb.merged.events.getAll({ pid: topStuff.pid })),
					...(p.draft.dpid !== undefined
						? await idb.merged.events.getAll({ dpid: p.draft.dpid })
						: []),
				],
				"eid",
				"asc",
			);
			const feats = eventsAll
				.filter((event) => event.type === "playerFeat")
				.map((event) => {
					return {
						eid: event.eid,
						season: event.season,
						text: helpers.correctLinkLid(g.get("lid"), event.text as any),
					};
				});
			const eventsFiltered = eventsAll.filter((event) => {
				// undefined is a temporary workaround for bug from commit 999b9342d9a3dc0e8f337696e0e6e664e7b496a4
				return !(
					event.type === "award" ||
					event.type === "injured" ||
					event.type === "healed" ||
					event.type === "hallOfFame" ||
					event.type === "playerFeat" ||
					event.type === "tragedy" ||
					event.type === undefined
				);
			});

			const events = [];
			for (const event of eventsFiltered) {
				events.push({
					eid: event.eid,
					text: await formatEventText(event),
					season: event.season,
				});
			}

			const leaders = await player.getLeaders(topStuff.pRaw);

			// Last regular season games, used by the player page "Recent games" panel
			const recentGames: {
				gid: number;
				season: number;
				oppAbbrev: string;
				oppTid: number;
				home: boolean;
				result: "W" | "L" | "T";
				teamPts: number;
				oppPts: number;
				diff: number;
				min: number;
				pts: number;
				trb: number;
				ast: number;
				fg: number;
				fga: number;
				tp: number;
				tpa: number;
				pm: number;
			}[] = [];
			if (isSport("basketball") && p.stats.length > 0) {
				const lastSeason = Math.max(...p.stats.map((row) => row.season));
				const games = await idb.merged.games.getAll({ season: lastSeason });
				const allGameStats = Array.from(
					new Set(Object.values(PLAYER_GAME_STATS).flatMap((x) => x.stats)),
				);
				for (
					let i = games.length - 1;
					i >= 0 && recentGames.length < 10;
					i--
				) {
					const game = games[i]!;
					if (game.playoffs) {
						continue;
					}

					let t0: 0 | 1 | undefined;
					let row;
					for (const idx of [0, 1] as const) {
						const found = game.teams[idx].players.find(
							(p2: any) => p2.pid === p.pid,
						);
						if (found) {
							t0 = idx;
							row = found;
							break;
						}
					}
					if (t0 === undefined || !row) {
						continue;
					}

					const t1 = t0 === 0 ? 1 : 0;
					const teamPts = game.teams[t0].pts;
					const oppPts = game.teams[t1].pts;
					if (teamPts === undefined || oppPts === undefined) {
						continue;
					}

					const winner = getWinner(game.teams);
					const result = winner === t0 ? "W" : winner === t1 ? "L" : "T";
					const processed = processPlayerStats(row, allGameStats) as Record<
						string,
						number
					>;
					const oppInfo = await getTeamInfoBySeason(
						game.teams[t1].tid,
						lastSeason,
					);
					recentGames.push({
						gid: game.gid,
						season: lastSeason,
						oppAbbrev: oppInfo?.abbrev ?? "???",
						oppTid: game.teams[t1].tid,
						home: t0 === 0,
						result,
						teamPts,
						oppPts,
						diff: teamPts - oppPts,
						min: processed.min ?? 0,
						pts: processed.pts ?? 0,
						trb: processed.trb ?? 0,
						ast: processed.ast ?? 0,
						fg: processed.fg ?? 0,
						fga: processed.fga ?? 0,
						tp: processed.tp ?? 0,
						tpa: processed.tpa ?? 0,
						pm: processed.pm ?? 0,
					});
				}
			}

			return {
				...topStuff,
				events,
				feats,
				leaders,
				ratings: RATINGS,
				recentGames,
			};
		}
	},
});
