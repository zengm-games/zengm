import { applyRealTeamInfo } from "../../common/applyRealTeamInfo.ts";
import { DEFAULT_LEVEL } from "../../common/budgetLevels.ts";
import {
	LEAGUE_DATABASE_VERSION,
	PHASE,
	REAL_PLAYERS_INFO,
} from "../../common/constants.ts";
import { defaultGameAttributes } from "../../common/defaultGameAttributes.ts";
import { choice, randInt, shuffle } from "../../common/random.ts";
import type {
	Conditions,
	GameAttributesLeague,
	Phase,
	Player,
	PlayerWithoutKey,
	Team,
} from "../../common/types.ts";
import { unwrapGameAttribute } from "../../common/unwrapGameAttribute.ts";
import { last, orderBy, range } from "../../common/utils.ts";
import { player, realRosters, team } from "../core/index.ts";
import getRealTeamPlayerData from "../core/league/create/getRealTeamPlayerData.ts";
import { applyRealPlayerPhotos } from "../core/league/processPlayerNewLeague.ts";
import oldAbbrevTo2020BBGMAbbrev from "../core/realRosters/oldAbbrevTo2020BBGMAbbrev.ts";
import { getPlayoffsByConfFromSettings } from "../core/season/getPlayoffsByConf.ts";
import { connectLeague, idb } from "../db/index.ts";
import { getPlayersActiveSeason } from "../db/merged/players.ts";
import { g, helpers, local, toUI } from "../util/index.ts";
import { getRealTeamInfo } from "../views/newLeague.ts";
import { getContractStartSeason } from "../util/getContractStartSeason.ts";
import { addContract, createContract } from "../core/contract/index.ts";
import { getSeasons } from "./exhibitionGame.ts";
import {
	countPickablePlayers,
	getLockedCount,
	getPickValidationError,
} from "../../common/eightyTwoZeroDraftHelpers.ts";

const NUM_EIGHTY_TWO_ZERO_DRAFT_ROUNDS = 12;

export type EightyTwoZeroDraftSource =
	| {
			type: "real";
	  }
	| {
			type: "league";
			lid: number;
	  };

type EightyTwoZeroDraftTeam = Pick<
	Team,
	"abbrev" | "imgURL" | "imgURLSmall" | "name" | "region" | "tid"
> & {
	players: Player[];
	season: number;
	seasonInfo?: {
		won: number;
		lost: number;
		tied: number;
		otl: number;
		roundsWonText?: string;
	};
	srID?: string;
};

let finalizing = false;

const getActiveDraftErrorMessage = (phase: Phase) => {
	if (phase === PHASE.DRAFT) {
		return "You can't start an 82-0 Draft while a regular draft is already in progress.";
	}

	if (phase === PHASE.FANTASY_DRAFT) {
		return "You can't start an 82-0 Draft while a fantasy draft is already in progress.";
	}

	if (phase === PHASE.EXPANSION_DRAFT) {
		return "You can't start an 82-0 Draft while an expansion draft is already in progress.";
	}
};

const getState = () => {
	const draft = local.eightyTwoZeroDraft;
	return {
		loading: false,
		started: draft !== undefined,
		...(draft ?? helpers.deepCopy(DEFAULT_EIGHTY_TWO_ZERO_DRAFT)),
	};
};

export const checkCanUse = () => {
	if (!g.get("godMode")) {
		throw new Error("God Mode is required for 82-0 Draft");
	}

	const activeDraftErrorMessage = getActiveDraftErrorMessage(g.get("phase"));
	if (activeDraftErrorMessage) {
		throw new Error(activeDraftErrorMessage);
	}
};

const getCappedLockedCount = (round: number, numPlayers: number) => {
	return Math.min(getLockedCount(round), Math.max(numPlayers - 1, 0));
};

const formatDraftTeam = (
	t: EightyTwoZeroDraftTeam,
	season: number,
	draft: NonNullable<typeof local.eightyTwoZeroDraft>,
) => {
	const lockedCount = getCappedLockedCount(draft.round, t.players.length);

	// This sort is used for disabling/locking players, not for anything else in the UI
	const players = orderBy(t.players, (p) => last(p.ratings).ovr, "desc").map(
		(p, i) => {
			return {
				locked: draft.lockTopPlayers && i < lockedCount,
				p,
			};
		},
	);

	if (draft.eliteBallKnowerMode) {
		shuffle(players);
	}

	return {
		...t,
		players,
		season,
	};
};

const fetchRandomRealTeam = async (
	option:
		| {
				season: number;
				prevSeason?: undefined;
				srID?: undefined;
		  }
		| {
				season?: undefined;
				prevSeason: number;
				srID: string;
		  }
		| undefined,
) => {
	if (!REAL_PLAYERS_INFO) {
		throw new Error("Real players are only available for basketball.");
	}

	const draft = local.eightyTwoZeroDraft!;

	const getTeam = async (season: number) => {
		const info = await realRosters.getLeagueInfo({
			type: "real",
			season,
			phase: PHASE.PLAYOFFS,
			randomDebuts: false,
			randomDebutsKeepCurrent: false,
			realDraftRatings: "rookie",
			realStats: "lastSeason",
			includeSeasonInfo: true,
			includePlayers: false,
			pidOffset: draft.round * 10000,
			preservePlayerOvrContext: true,
		});

		let teams = info.teams as unknown as (EightyTwoZeroDraftTeam & {
			srID: string;
		})[];
		if (option?.srID) {
			const abbrev = oldAbbrevTo2020BBGMAbbrev(option.srID);
			teams = teams.filter((t) => oldAbbrevTo2020BBGMAbbrev(t.srID) === abbrev);
		}

		if (teams.length > 0) {
			return choice(teams);
		}
	};

	const NUM_TRIES_TO_FIND_TEAM = 10;
	let season;
	let t;
	for (let i = 0; i < NUM_TRIES_TO_FIND_TEAM; i++) {
		season =
			option?.season ??
			randInt(REAL_PLAYERS_INFO.MIN_SEASON, REAL_PLAYERS_INFO.MAX_SEASON);
		t = await getTeam(season);
		if (t) {
			break;
		}
	}

	if (!t || season === undefined) {
		// Couldn't find a team in a random year in NUM_TRIES_TO_FIND_TEAM tries... search within +/- 5 years of previous season, in case this was a brief existence
		if (option?.srID !== undefined) {
			const seasons = [
				Math.max(REAL_PLAYERS_INFO.MIN_SEASON, option.prevSeason - 5),
				Math.min(REAL_PLAYERS_INFO.MAX_SEASON, option.prevSeason + 5),
			] as const;
			const allSeasons = range(seasons[0], seasons[1] + 1);
			shuffle(allSeasons);
			for (const mySeason of allSeasons) {
				t = await getTeam(mySeason);
				if (t) {
					season = mySeason;
					break;
				}
			}
		}

		if (!t || season === undefined) {
			throw new Error("Failed to find team");
		}
	}

	return formatDraftTeam(t, season, draft);
};

const fetchRandomLeagueTeam = async (
	lid: number,
	option:
		| {
				season: number;
				prevSeason?: undefined;
				tid?: undefined;
		  }
		| {
				season?: undefined;
				prevSeason: number;
				tid: number;
		  }
		| undefined,
) => {
	const draft = local.eightyTwoZeroDraft!;
	const seasonRange = await getSeasons(lid);
	if (!seasonRange) {
		throw new Error("Selected league has no usable seasons.");
	}

	const getTeam = async (
		season: number,
	): Promise<EightyTwoZeroDraftTeam | undefined> => {
		const league = await connectLeague(lid);
		try {
			const gameAttributesStore = league.transaction("gameAttributes").store;
			const getGameAttribute = async <T extends keyof GameAttributesLeague>(
				key: T,
			): Promise<GameAttributesLeague[T]> => {
				const value =
					(await gameAttributesStore.get(key))?.value ??
					defaultGameAttributes[key];
				return unwrapGameAttribute(
					{
						[key]: value,
					},
					key,
				);
			};

			const numGamesPlayoffSeries = await getGameAttribute(
				"numGamesPlayoffSeries",
			);
			const currentSeason = await getGameAttribute("season");
			const currentPhase = await getGameAttribute("phase");
			const confs = await getGameAttribute("confs");
			const playoffsByConf = await getGameAttribute("playoffsByConf");

			const isCurrentOngoingSeason =
				season === currentSeason && currentPhase < PHASE.DRAFT;

			const teams = await league.transaction("teams").store.getAll();
			let teamSeasons = await league
				.transaction("teamSeasons")
				.store.index("season, tid")
				.getAll(IDBKeyRange.bound([season], [season, ""]));

			if (option?.tid !== undefined) {
				teamSeasons = teamSeasons.filter((ts) => ts.tid === option.tid);
			}

			if (teamSeasons.length === 0) {
				return;
			}

			const teamSeason = choice(teamSeasons);
			const t = teams.find((teamItem) => teamItem.tid === teamSeason.tid);
			if (!t) {
				return;
			}

			const teamPlayers = (await getPlayersActiveSeason(league, season)).filter(
				(p) => {
					const seasonStats =
						p.stats.findLast((row) => row.season === season && !row.playoffs) ??
						p.stats.findLast((row) => row.season === season);
					const onTeam = isCurrentOngoingSeason
						? p.tid === teamSeason.tid
						: seasonStats?.tid === teamSeason.tid;
					if (!onTeam) {
						return false;
					}

					const seasonRatings = p.ratings.findLast(
						(row) => row.season === season,
					);
					if (!seasonRatings) {
						return false;
					}
					p.ratings = [seasonRatings];
					p.stats = seasonStats ? [seasonStats] : [];

					return true;
				},
			);

			if (teamPlayers.length === 0) {
				return;
			}

			const playoffSeries = await league
				.transaction("playoffSeries")
				.store.get(season);

			let roundsWonText;
			if (season === currentSeason && currentPhase < PHASE.PLAYOFFS) {
				roundsWonText = "";
			} else {
				roundsWonText = helpers.roundsWonText({
					playoffRoundsWon: teamSeason.playoffRoundsWon,
					numPlayoffRounds: numGamesPlayoffSeries.length,
					playoffsByConf:
						playoffSeries?.byConf ??
						getPlayoffsByConfFromSettings({
							confs,
							playoffsByConf,
						}),
					showMissedPlayoffs: true,
				});
			}

			return {
				abbrev: t.abbrev,
				imgURL: t.imgURL,
				imgURLSmall: t.imgURLSmall,
				name: t.name,
				players: teamPlayers,
				region: t.region,
				season,
				seasonInfo: {
					lost: teamSeason.lost,
					otl: teamSeason.otl,
					roundsWonText,
					tied: teamSeason.tied,
					won: teamSeason.won,
				},
				tid: t.tid,
			};
		} finally {
			league.close();
		}
	};

	const NUM_TRIES_TO_FIND_TEAM = 10;
	let season;
	let t;
	for (let i = 0; i < NUM_TRIES_TO_FIND_TEAM; i++) {
		season =
			option?.season ?? randInt(seasonRange.seasonStart, seasonRange.seasonEnd);
		t = await getTeam(season);
		if (t) {
			break;
		}
	}

	if (!t || season === undefined) {
		if (option?.tid !== undefined) {
			const seasons = [
				Math.max(seasonRange.seasonStart, option.prevSeason - 5),
				Math.min(seasonRange.seasonEnd, option.prevSeason + 5),
			] as const;
			const allSeasons = range(seasons[0], seasons[1] + 1);
			shuffle(allSeasons);
			for (const mySeason of allSeasons) {
				t = await getTeam(mySeason);
				if (t) {
					season = mySeason;
					break;
				}
			}
		}

		if (!t || season === undefined) {
			throw new Error("Failed to find team");
		}
	}

	return formatDraftTeam(t, season, draft);
};

const loadRandomTeam = async (lifeline?: "newSeason" | "newTeam") => {
	const draft = local.eightyTwoZeroDraft;
	if (!draft) {
		throw new Error("No 82-0 Draft in progress.");
	}

	const isReal = draft.source.type === "real";
	const realTeamInfo = isReal ? await getRealTeamInfo() : undefined;

	const MAX_RANDOM_TEAM_RETRIES = 100;
	for (let i = 0; i < MAX_RANDOM_TEAM_RETRIES; i++) {
		let currentTeam;
		if (draft.source.type === "real") {
			const option: Parameters<typeof fetchRandomRealTeam>[0] =
				!draft.currentTeam || !lifeline
					? undefined
					: lifeline === "newSeason"
						? {
								prevSeason: draft.currentTeam.season,
								srID: draft.currentTeam.srID!,
							}
						: {
								season: draft.currentTeam.season,
							};
			currentTeam = await fetchRandomRealTeam(option);
		} else {
			const option: Parameters<typeof fetchRandomLeagueTeam>[1] =
				!draft.currentTeam || !lifeline
					? undefined
					: lifeline === "newSeason"
						? {
								prevSeason: draft.currentTeam.season,
								tid: draft.currentTeam.tid,
							}
						: {
								season: draft.currentTeam.season,
							};
			currentTeam = await fetchRandomLeagueTeam(draft.source.lid, option);
		}

		const pickableCount = countPickablePlayers(
			currentTeam.players,
			draft.picks,
		);
		if (pickableCount > 0) {
			if (realTeamInfo) {
				applyRealTeamInfo(currentTeam, realTeamInfo, currentTeam.season);
			}
			draft.currentTeam = currentTeam;
			return;
		}
	}

	throw new Error("Could not find a team with an available player.");
};

export const DEFAULT_EIGHTY_TWO_ZERO_DRAFT = {
	round: 1,
	picks: [],
	currentTeam: undefined,
	eliteBallKnowerMode: false,
	lifelinesUsed: {
		newTeam: false,
		newSeason: false,
		unlock: false,
	},
	lockTopPlayers: true,
	source: {
		type: "real",
	} as EightyTwoZeroDraftSource,
};

const start = async ({
	eliteBallKnowerMode,
	lockTopPlayers,
	source,
}: {
	eliteBallKnowerMode: boolean;
	lockTopPlayers: boolean;
	source: EightyTwoZeroDraftSource;
}) => {
	checkCanUse();

	if (source.type === "real" && !REAL_PLAYERS_INFO) {
		throw new Error("Real players are only available for basketball.");
	}

	local.eightyTwoZeroDraft = helpers.deepCopy(DEFAULT_EIGHTY_TWO_ZERO_DRAFT);
	local.eightyTwoZeroDraft.eliteBallKnowerMode = eliteBallKnowerMode;
	local.eightyTwoZeroDraft.lockTopPlayers = lockTopPlayers;
	local.eightyTwoZeroDraft.source = source;
	try {
		await loadRandomTeam();
	} catch (error) {
		// Otherwise a failed initial load leaves started=true with no
		// currentTeam, and the view is stuck on Loading with no recovery.
		local.eightyTwoZeroDraft = undefined;
		throw error;
	}

	return getState();
};

const useLifeline = async (lifeline: "newTeam" | "newSeason" | "unlock") => {
	const draft = local.eightyTwoZeroDraft;
	if (!draft) {
		throw new Error("No 82-0 Draft in progress");
	}

	if (draft.lifelinesUsed[lifeline]) {
		throw new Error("Lifeline already used");
	}

	if (lifeline === "newTeam" || lifeline === "newSeason") {
		await loadRandomTeam(lifeline);
		draft.lifelinesUsed[lifeline] = true;
	} else {
		if (draft.currentTeam) {
			draft.currentTeam.players = draft.currentTeam.players.map((row) => {
				return {
					locked: false,
					p: row.p,
				};
			});
			draft.lifelinesUsed.unlock = true;
		}
	}

	return getState();
};

const pick = async ({
	expectedRound,
	pickIndex,
}: {
	expectedRound: number;
	pickIndex: number;
}) => {
	checkCanUse();

	const draft = local.eightyTwoZeroDraft;
	if (!draft) {
		throw new Error("No 82-0 Draft in progress");
	}

	if (draft.round !== expectedRound) {
		throw new Error("This draft has already advanced to another round");
	}

	const currentTeam = draft.currentTeam;
	if (!currentTeam) {
		throw new Error("No team is available for this round");
	}

	const playerInfo = helpers.deepCopy(currentTeam.players[pickIndex]);

	const validationError = getPickValidationError({
		picks: draft.picks,
		playerInfo,
	});
	if (validationError) {
		throw new Error(validationError);
	}
	const p = playerInfo!.p;

	const previousRound = draft.round;
	draft.picks.push({
		p,
		teamAbbrev: currentTeam.abbrev,
		season: currentTeam.season,
	});

	if (draft.picks.length === NUM_EIGHTY_TWO_ZERO_DRAFT_ROUNDS) {
		draft.currentTeam = undefined;
		return getState();
	}

	draft.round += 1;
	draft.currentTeam = undefined;
	try {
		await loadRandomTeam();
	} catch (error) {
		draft.picks.pop();
		draft.round = previousRound;
		draft.currentTeam = currentTeam;
		throw error;
	}

	return getState();
};

const normalizePick = async (
	pick: NonNullable<typeof local.eightyTwoZeroDraft>["picks"][number],
	teamJerseyNumbers: string[],
) => {
	const p: PlayerWithoutKey = helpers.deepCopy(pick.p);
	delete p.pid;

	const seasonOffset = g.get("season") - pick.season;
	p.born.year += seasonOffset;
	p.draft.year += seasonOffset;
	p.tid = g.get("userTid");
	p.retiredYear = Infinity;
	p.gamesUntilTradable = 0;
	p.injuries = [];
	p.injury = {
		type: "Healthy",
		gamesRemaining: 0,
	};
	p.numDaysFreeAgent = 0;
	p.ptModifier = 1;
	p.contracts = [];
	delete p.owedByTids;
	p.stats = [];
	p.statsTids = [];
	p.watch = undefined;
	p.yearsFreeAgent = 0;

	const ratings = helpers.deepCopy(last(p.ratings));
	ratings.season = g.get("season");
	p.ratings = [ratings];
	p.draft.ovr = ratings.ovr;
	p.draft.pot = ratings.pot;
	p.draft.skills = ratings.skills;

	addContract(
		p,
		createContract({
			contract: {
				amount: g.get("minContract"),
				// 1 year contract
				exp: getContractStartSeason(),
			},
			type: "freeAgent",
		}),
	);

	const p2 = await player.augmentPartialPlayer(
		p,
		DEFAULT_LEVEL,
		LEAGUE_DATABASE_VERSION,
	);
	player.setJerseyNumber(
		p2,
		await player.genJerseyNumber(p2, teamJerseyNumbers),
	);
	teamJerseyNumbers.push(p2.jerseyNumber!);
	await player.updateValues(p2);

	return p2;
};

const finalize = async (param: unknown, conditions: Conditions) => {
	checkCanUse();

	if (finalizing) {
		throw new Error("82-0 Draft is already finalizing.");
	}

	const draft = local.eightyTwoZeroDraft;
	if (!draft || draft.picks.length !== NUM_EIGHTY_TWO_ZERO_DRAFT_ROUNDS) {
		throw new Error("You must draft 12 players before finalizing.");
	}

	finalizing = true;
	try {
		const teamJerseyNumbers: string[] = [];
		const playersToAdd: Player[] = [];
		for (const pick of draft.picks) {
			playersToAdd.push(await normalizePick(pick, teamJerseyNumbers));
		}

		const oldRoster = await idb.cache.players.indexGetAll(
			"playersByTid",
			g.get("userTid"),
		);
		for (const p of oldRoster) {
			await player.retire(p, conditions);
		}
		await idb.cache.players.putAll(oldRoster);

		if (draft.source.type === "real") {
			const { realPlayerPhotos } = await getRealTeamPlayerData(
				{ fileHasPlayers: true, fileHasTeams: false },
				conditions,
			);

			for (const p of playersToAdd) {
				applyRealPlayerPhotos(realPlayerPhotos, p);
			}
		}
		await idb.cache.players.putAll(playersToAdd);
		await team.rosterAutoSort(g.get("userTid"), false);

		local.eightyTwoZeroDraft = undefined;
		await toUI("realtimeUpdate", [["playerMovement"]]);

		return getState();
	} finally {
		finalizing = false;
	}
};

const cancel = () => {
	local.eightyTwoZeroDraft = undefined;
	return getState();
};

export default {
	cancel,
	finalize,
	pick,
	start,
	useLifeline,
};
