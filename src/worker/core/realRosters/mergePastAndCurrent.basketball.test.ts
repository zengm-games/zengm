import { assert, describe, test } from "vitest";
import { PHASE } from "../../../common/constants.ts";
import {
	mergeData,
	mergeStats,
	type BasketballCurrent,
	type BasketballPast,
} from "./mergePastAndCurrent.basketball.ts";

const emptyBoth = {
	awards: {},
	bios: {},
	draftPicks: {},
	injuries: {},
	playIns: {},
	playoffSeries: {},
	ratings: [],
	salaries: {},
	teams: {},
	teamSeasons: {},
};
const emptyPast: BasketballPast = {
	...emptyBoth,
	expansionDrafts: {},
	freeAgents: [],
	relatives: [],
	retiredJerseyNumbers: {},
	scheduledEventsGameAttributes: [],
	scheduledEventsTeams: [],
};
const emptyCurrent: BasketballCurrent = emptyBoth;

describe("mergeData", () => {
	test("combines rows of players in both files, and keeps players in only one", () => {
		const { teams } = mergeData(
			{
				...emptyPast,
				teams: {
					both: [{ season: 2025, abbrev: "BOS" }],
					retired: [{ season: 2025, abbrev: "LAL" }],
				},
			},
			{
				...emptyCurrent,
				teams: {
					both: [{ season: 2027, abbrev: "NYC" }],
					rookie: [{ season: 2027, abbrev: "PHI" }],
				},
			},
		);

		assert.deepStrictEqual(teams, {
			both: [
				{ season: 2025, abbrev: "BOS" },
				{ season: 2027, abbrev: "NYC" },
			],
			retired: [{ season: 2025, abbrev: "LAL" }],
			rookie: [{ season: 2027, abbrev: "PHI" }],
		});
	});

	test("keeps injuries sorted with the most recent first", () => {
		const past = {
			season: 2025,
			phase: PHASE.PRESEASON,
			type: "Old",
			gamesRemaining: 1,
		};
		const current = {
			season: 2027,
			phase: PHASE.PRESEASON,
			type: "New",
			gamesRemaining: 1,
		};

		const { injuries } = mergeData(
			{ ...emptyPast, injuries: { a: [past] } },
			{ ...emptyCurrent, injuries: { a: [current] } },
		);

		assert.deepStrictEqual(injuries, { a: [current, past] });
	});

	test("keeps ratings sorted by slug and then season", () => {
		const makeRatings = (slug: string, season: number) => ({
			slug,
			season,
			hgt: 50,
			stre: 50,
			spd: 50,
			jmp: 50,
			endu: 50,
			ins: 50,
			dnk: 50,
			ft: 50,
			fg: 50,
			tp: 50,
			diq: 50,
			oiq: 50,
			drb: 50,
			pss: 50,
			reb: 50,
		});

		const { ratings } = mergeData(
			{
				...emptyPast,
				ratings: [
					makeRatings("a", 2025),
					makeRatings("a", 2026),
					makeRatings("c", 2026),
				],
			},
			{
				...emptyCurrent,
				ratings: [
					makeRatings("a", 2027),
					makeRatings("b", 2027),
					makeRatings("c", 2027),
				],
			},
		);

		assert.deepStrictEqual(
			ratings.map(({ slug, season }) => [slug, season]),
			[
				["a", 2025],
				["a", 2026],
				["a", 2027],
				["b", 2027],
				["c", 2026],
				["c", 2027],
			],
		);
	});
});

test("mergeStats combines player rows and seasons", () => {
	const makeStats = (season: number) => ({
		season,
		abbrev: "BOS",
		jerseyNumber: "0",
	});
	const teamStats = { BOS: { regularSeason: { gp: 1, pts: 100, oppPts: 90 } } };

	assert.deepStrictEqual(
		mergeStats(
			{
				seasonLeaders: {},
				stats: { a: [makeStats(2026)] },
				teamStats: { 2026: teamStats },
			},
			{
				seasonLeaders: {},
				stats: { a: [makeStats(2027)] },
				teamStats: { 2027: teamStats },
			},
		),
		{
			seasonLeaders: {},
			stats: { a: [makeStats(2026), makeStats(2027)] },
			teamStats: { 2026: teamStats, 2027: teamStats },
		},
	);
});
