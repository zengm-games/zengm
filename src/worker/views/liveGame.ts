import { player, team } from "../core/index.ts";
import { idb } from "../db/index.ts";
import { g, helpers } from "../util/index.ts";
import {
	makeAbbrevsUnique,
	setTeamInfo,
	type TeamSeasonOverride,
} from "./gameLog.ts";
import type { AllStars, Game } from "../../common/types.ts";
import { defineView } from "../util/defineView.ts";
import { PHASE, STARTING_NUM_TIMEOUTS } from "../../common/constants.ts";
import { formatClock } from "../../common/formatClock.ts";
import { getPeriodName } from "../../common/getPeriodName.ts";
import { bySport } from "../../common/sportFunctions.ts";
import type { RouteParams } from "../../ui/router/types.ts";
import { isAllStarTid } from "../../common/specialGames.ts";
import { updateRecordForGameResult } from "../../common/updateRecordForGameResult.ts";

const processInputs = (params: RouteParams<"liveGame">, ctxBBGM: any) => {
	const obj: {
		fromAction: boolean;
		gid?: number;
		playByPlay?: unknown[];
		// Descripteur de rejeu du moteur 2D (basket uniquement)
		zengm2d?: any;
		// Session de direct V2 (coaching, snapshot) : payload initial sans DB
		liveV2?: any;
	} = {
		fromAction: !!ctxBBGM.fromAction,
	};

	if (ctxBBGM.playByPlay !== undefined) {
		obj.gid = ctxBBGM.gidOneGame;
		obj.playByPlay = ctxBBGM.playByPlay;
	} else if (ctxBBGM.gidOneGame !== undefined) {
		obj.gid = ctxBBGM.gidOneGame;
	}

	if (ctxBBGM.zengm2d !== undefined) {
		obj.zengm2d = ctxBBGM.zengm2d;
	}

	if (ctxBBGM.liveV2 !== undefined) {
		obj.liveV2 = ctxBBGM.liveV2;
	}

	return obj;
};

export const boxScoreToLiveSim = async ({
	allStars,
	boxScore,
	confetti,
	playByPlay,
	teamSeasonOverrides,
	zengm2d,
}: {
	allStars: AllStars | undefined;
	boxScore: Game;
	confetti: boolean;
	playByPlay: unknown[];
	teamSeasonOverrides?: [TeamSeasonOverride, TeamSeasonOverride];
	/**
	 * Descripteur de rejeu du moteur 2D (basket uniquement). Permet a l'UI
	 * d'afficher la visionneuse 2D du match regarde en direct.
	 */
	zengm2d?: any;
}) => {
	const otl = g.get("otl", "current");

	// Stats to set to 0
	const resetStatsPlayer = [...player.stats.raw];
	if (player.stats.byPos) {
		resetStatsPlayer.push(...player.stats.byPos);
	}
	const resetStatsTeam = [...team.stats.raw];
	if (team.stats.byPos) {
		resetStatsTeam.push(...team.stats.byPos);
	}

	const initialBoxScore: any = boxScore;

	if (__SPORT === "basketball") {
		resetStatsTeam.push("ba");

		initialBoxScore.elam = allStars ? g.get("elamASG") : g.get("elam");
		initialBoxScore.elamOvertime = g.get("elamOvertime");
	}

	initialBoxScore.overtime = "";
	initialBoxScore.quarter = "";

	// Initialize quarterShort so there is something to display immediately
	initialBoxScore.quarterShort = bySport({
		baseball: "1",
		default:
			initialBoxScore.numPeriods === 0
				? "OT"
				: `${getPeriodName(initialBoxScore.numPeriods, true)}1`,
	});

	// Basketball clock is in seconds
	const clock =
		__SPORT === "basketball"
			? g.get("quarterLength") * 60
			: g.get("quarterLength");
	initialBoxScore.time = formatClock(clock);
	initialBoxScore.gameOver = false;
	delete initialBoxScore.shootout;

	for (const i of [0, 1] as const) {
		const t = initialBoxScore.teams[i];

		// Fix records, taking out result of this game
		updateRecordForGameResult(t, initialBoxScore, otl, -1);

		await setTeamInfo(
			t,
			i,
			allStars,
			initialBoxScore,
			teamSeasonOverrides?.[i],
		);
		t.ptsQtrs = [];

		for (const stat of resetStatsTeam) {
			if (Object.hasOwn(t, stat)) {
				t[stat] = 0;
			}
		}

		// Special reset of shootout stats to undefined, since that is used in the UI to identify if we're in a shootout yet
		delete t.sPts;
		delete t.sAtt;

		for (let j = 0; j < t.players.length; j++) {
			const p = t.players[j];

			// Fix for players who were hurt this game - don't show right away! And handle players playing through an injury who were injured again.
			if (p.injury.newThisGame) {
				p.injury = p.injuryAtStart
					? {
							...p.injuryAtStart,
							playingThrough: true,
						}
					: {
							type: "Healthy",
							gamesRemaining: 0,
						};
			}

			for (const stat of resetStatsPlayer) {
				if (Object.hasOwn(p, stat)) {
					p[stat] = 0;
				}
			}
		}
	}
	makeAbbrevsUnique(initialBoxScore.teams);

	// For FBGM, build up scoringSummary from events, to handle deleting a score due to penalty
	if (
		bySport({
			baseball: true,
			basketball: false,
			football: true,
			hockey: true,
		})
	) {
		initialBoxScore.scoringSummary = [];
	}

	if (STARTING_NUM_TIMEOUTS !== undefined) {
		initialBoxScore.teams[0].timeouts = STARTING_NUM_TIMEOUTS;
		initialBoxScore.teams[1].timeouts = STARTING_NUM_TIMEOUTS;
	}

	return {
		confetti,
		events: playByPlay,
		initialBoxScore,
		otl,
		quarterLength: g.get("quarterLength"),
		zengm2d,
	};
};

export default defineView({
	id: "liveGame",
	processInputs,
	load: async ({ inputs, updateEvents }) => {
		const redirectToMenu = {
			redirectUrl: helpers.leagueUrl(["daily_schedule"]),
		};

		if (updateEvents.has("firstRun") && !inputs.fromAction) {
			return redirectToMenu;
		}

		if (inputs.liveV2) {
			return {
				initialBoxScore: inputs.liveV2.initialBoxScore,
				events: inputs.playByPlay ?? [],
				zengm2d: inputs.zengm2d,
				confetti: inputs.liveV2.confetti,
				otl: inputs.liveV2.otl,
				quarterLength: inputs.liveV2.quarterLength,
				liveV2: {
					coaching: inputs.liveV2.coaching,
					info: inputs.liveV2.info,
				},
			};
		}

		if (
			inputs.gid !== undefined &&
			inputs.playByPlay !== undefined &&
			inputs.playByPlay.length > 0
		) {
			const boxScoreRaw = await idb.merged.games.get(inputs.gid);

			if (!boxScoreRaw) {
				throw new Error("Invalid gid");
			}

			// Copy because boxScoreToLiveSim modifies the box score
			const boxScore = helpers.deepCopy(boxScoreRaw);

			const allStarGame = isAllStarTid(boxScore.teams[0].tid);
			let allStars;

			if (allStarGame) {
				allStars = await idb.cache.allStars.get(g.get("season"));

				if (!allStars) {
					return redirectToMenu;
				}
			}

			let confetti = false;
			if (
				boxScore.playoffs &&
				boxScore.numGamesToWinSeries !== undefined &&
				g.get("phase") >= PHASE.PLAYOFFS
			) {
				const playoffSeries = await idb.cache.playoffSeries.get(
					g.get("season"),
				);
				if (playoffSeries) {
					const finalRound = playoffSeries.series.at(-1);
					if (finalRound?.length === 1) {
						const finalMatchup = finalRound[0]!;
						if (
							(finalMatchup.home.tid === boxScore.teams[0].tid &&
								finalMatchup.away?.tid === boxScore.teams[1].tid) ||
							(finalMatchup.home.tid === boxScore.teams[1].tid &&
								finalMatchup.away?.tid === boxScore.teams[0].tid)
						) {
							const maxWon = Math.max(
								finalMatchup.home.won,
								finalMatchup.away?.won ?? 0,
							);
							if (maxWon >= boxScore.numGamesToWinSeries) {
								confetti = true;
							}
						}
					}
				}
			}

			return boxScoreToLiveSim({
				allStars,
				boxScore,
				confetti,
				playByPlay: inputs.playByPlay,
				zengm2d: inputs.zengm2d,
			});
		}
	},
});
