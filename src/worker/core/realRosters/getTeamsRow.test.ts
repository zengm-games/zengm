import { assert, describe, test } from "vitest";
import { PHASE, PLAYER } from "../../../common/constants.ts";
import { getTeamsRow } from "./getTeamsRow.ts";

const season = 2027;

describe("rows with no phase", () => {
	const first = { season, abbrev: "BOS" };
	const last = { season, abbrev: "LAL" };
	const rows = [
		{ season: season - 1, abbrev: "ATL" },
		first,
		last,
		{ season: season + 1, abbrev: "CHI" },
	];

	test("first team before the playoffs", () => {
		assert.strictEqual(getTeamsRow(rows, season, PHASE.PRESEASON), first);
	});

	test("last team in the playoffs or later", () => {
		assert.strictEqual(getTeamsRow(rows, season, PHASE.PLAYOFFS), last);
		assert.strictEqual(getTeamsRow(rows, season, PHASE.DRAFT), last);
	});
});

test("player who changed teams", () => {
	const preseason = { season, abbrev: "BOS" };
	const regularSeason = { season, abbrev: "LAL", phase: PHASE.REGULAR_SEASON };
	const draftLottery = {
		season,
		abbrev: PLAYER.FREE_AGENT,
		phase: PHASE.DRAFT_LOTTERY,
	};
	const rows = [preseason, regularSeason, draftLottery];

	assert.strictEqual(getTeamsRow(rows, season, PHASE.PRESEASON), preseason);
	assert.strictEqual(
		getTeamsRow(rows, season, PHASE.REGULAR_SEASON),
		regularSeason,
	);
	assert.strictEqual(getTeamsRow(rows, season, PHASE.PLAYOFFS), regularSeason);
	assert.strictEqual(getTeamsRow(rows, season, PHASE.DRAFT), draftLottery);
});

test("player who signed during the season is not on that team in the preseason", () => {
	const row = { season, abbrev: "LAL", phase: PHASE.REGULAR_SEASON };

	assert.strictEqual(getTeamsRow([row], season, PHASE.PRESEASON), undefined);
	assert.strictEqual(getTeamsRow([row], season, PHASE.REGULAR_SEASON), row);
});
