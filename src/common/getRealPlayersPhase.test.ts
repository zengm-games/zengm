import { assert, test } from "vitest";
import { PHASE, REAL_PLAYERS_INFO } from "./constants.ts";
import { getRealPlayersPhase } from "./getRealPlayersPhase.ts";

const season = REAL_PLAYERS_INFO!.MAX_SEASON;

test("keeps the regular season for the season in progress", () => {
	assert.strictEqual(
		getRealPlayersPhase({
			inProgressSeason: season,
			phase: PHASE.REGULAR_SEASON,
			season,
		}),
		PHASE.REGULAR_SEASON,
	);
});

test("switches from the regular season to the preseason for past seasons", () => {
	assert.strictEqual(
		getRealPlayersPhase({
			inProgressSeason: season,
			phase: PHASE.REGULAR_SEASON,
			season: season - 1,
		}),
		PHASE.PRESEASON,
	);
});

test("keeps other phases", () => {
	assert.strictEqual(
		getRealPlayersPhase({
			inProgressSeason: undefined,
			phase: PHASE.DRAFT,
			season: season - 1,
		}),
		PHASE.DRAFT,
	);
});
