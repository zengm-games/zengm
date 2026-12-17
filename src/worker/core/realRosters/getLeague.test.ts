import { afterAll, assert, beforeAll, describe, test } from "vitest";
import { PHASE, REAL_PLAYERS_INFO } from "../../../common/constants.ts";
import type { GetLeagueOptionsReal } from "../../../common/types.ts";
import { helpers } from "../../util/index.ts";
import getLeague from "./getLeague.ts";
import loadDataBasketball, {
	type Basketball,
	type BasketballTeamSeason,
} from "./loadData.basketball.ts";
import loadStatsBasketball, {
	type BasketballStats,
} from "./loadStats.basketball.ts";

const options: GetLeagueOptionsReal = {
	type: "real",
	season: REAL_PLAYERS_INFO!.MAX_SEASON,
	phase: PHASE.REGULAR_SEASON,
	randomDebuts: false,
	randomDebutsKeepCurrent: false,
	realDraftRatings: "rookie",
	realStats: "lastSeason",
	includePlayers: false,
};

const getTeam = (
	league: Awaited<ReturnType<typeof getLeague>>,
	abbrev: string,
) => {
	const t = league.teams.find((t) => t.abbrev === abbrev && !t.disabled);
	if (!t) {
		throw new Error("Team not found");
	}
	return t;
};

// Legends leagues never have a schedule
const getSchedule = (league: Awaited<ReturnType<typeof getLeague>>) =>
	"schedule" in league ? league.schedule : undefined;

describe("starting during the regular season", () => {
	const season = options.season;

	const bos: BasketballTeamSeason = {
		won: 2,
		lost: 1,
		wonHome: 1,
		lostHome: 0,
		wonAway: 1,
		lostAway: 1,
		wonDiv: 1,
		lostDiv: 0,
		wonConf: 2,
		lostConf: 0,
		lastTen: [1, 1, 0],
		streak: 2,
	};
	const lal: BasketballTeamSeason = {
		won: 0,
		lost: 1,
		wonHome: 0,
		lostHome: 1,
		wonAway: 0,
		lostAway: 0,
		wonDiv: 0,
		lostDiv: 0,
		wonConf: 0,
		lostConf: 0,
		lastTen: [0],
		streak: -1,
	};

	// Override the real data, since it changes as the real season progresses
	let basketball: Basketball;
	let basketballStats: BasketballStats;
	let realInProgressSeason: Basketball["inProgressSeason"];
	let realTeamStats: BasketballStats["teamStats"][number] | undefined;
	beforeAll(async () => {
		basketball = await loadDataBasketball();
		basketballStats = await loadStatsBasketball();
		realInProgressSeason = basketball.inProgressSeason;
		realTeamStats = basketballStats.teamStats[season];

		basketball.inProgressSeason = {
			season,
			teamSeasons: { BOS: bos, LAL: lal },
			schedule: [
				{ day: 5, homeAbbrev: "BOS", awayAbbrev: "LAL" },
				{ day: 7, homeAbbrev: "LAL", awayAbbrev: "BOS" },
			],
		};
		basketballStats.teamStats[season] = {
			BOS: { regularSeason: { gp: 3, pts: 330, oppPts: 300 } },
		};
	});
	afterAll(() => {
		basketball.inProgressSeason = realInProgressSeason;
		if (realTeamStats) {
			basketballStats.teamStats[season] = realTeamStats;
		} else {
			delete basketballStats.teamStats[season];
		}
	});

	for (const realStats of ["none", "lastSeason", "all"] as const) {
		test(`includes records and remaining schedule, realStats ${realStats}`, async () => {
			const league = await getLeague({ ...options, realStats });
			const t = getTeam(league, "BOS");
			const t2 = getTeam(league, "LAL");

			const teamSeason = t.seasons!.at(-1)!;
			assert.strictEqual(teamSeason.season, season);
			for (const key of helpers.keys(bos)) {
				assert.deepStrictEqual<unknown>(teamSeason[key], bos[key], key);
			}
			assert.strictEqual(teamSeason.gpHome, 1);
			assert.strictEqual(teamSeason.playoffRoundsWon, -1);
			assert.strictEqual(teamSeason.clinchedPlayoffs, undefined);
			assert.strictEqual(
				t.seasons!.filter((row) => row.season === season).length,
				1,
			);

			const currentStats = (t.stats ?? []).filter(
				(row) => row.season === season,
			);
			assert.deepStrictEqual(
				currentStats,
				realStats === "none"
					? []
					: [
							{
								gp: 3,
								pts: 330,
								oppPts: 300,
								tid: t.tid,
								season,
								playoffs: false,
							},
						],
			);

			assert.deepStrictEqual(getSchedule(league), [
				{ day: 5, homeTid: t.tid, awayTid: t2.tid },
				{ day: 7, homeTid: t2.tid, awayTid: t.tid },
			]);
		});
	}

	test("preseason does not include anything from the in-progress season", async () => {
		const league = await getLeague({
			...options,
			phase: PHASE.PRESEASON,
			realStats: "all",
		});
		const t = getTeam(league, "BOS");

		const teamSeason = t.seasons!.at(-1)!;
		assert.strictEqual(teamSeason.season, season);
		assert.strictEqual(teamSeason.won, 0);
		assert.strictEqual(
			t.stats!.some((row) => row.season === season),
			false,
		);
		assert.strictEqual(getSchedule(league), undefined);
	});

	test("errors for any other season", async () => {
		let message;
		try {
			await getLeague({ ...options, season: season - 1 });
		} catch (error) {
			message = error.message;
		}
		assert.match(
			message,
			/only possible for the season currently being played/,
		);
	});
});

test("team stats for a past season only include the playoffs if they are over", async () => {
	const getRows = async (phase: GetLeagueOptionsReal["phase"]) => {
		const league = await getLeague({ ...options, season: 1965, phase });
		return getTeam(league, "BOS").stats!.map((row) => [row.playoffs, row.gp]);
	};

	assert.deepStrictEqual(await getRows(PHASE.PLAYOFFS), [[false, 80]]);
	assert.deepStrictEqual(await getRows(PHASE.DRAFT), [
		[false, 80],
		[true, 12],
	]);
});
