import { assert, describe, test } from "vitest";
import { range } from "../../../common/utils.ts";
import { getPassingHelp } from "./shotSelection.ts";
import { getRankedAverage, RANK_WEIGHTS } from "./synergy.ts";

describe("getRankedAverage", () => {
	test("same scale for any number of players", () => {
		for (const weights of Object.values(RANK_WEIGHTS)) {
			for (const numPlayers of range(1, 11)) {
				const values = Array.from({ length: numPlayers }, () => 0.6);
				assert.approximately(getRankedAverage(values, weights), 0.6, 1e-9);
			}
		}
	});

	test("best players matter most", () => {
		assert.isAbove(getRankedAverage([0.8, 0.4], RANK_WEIGHTS.B), 0.6);
	});

	test("ignore one player", () => {
		assert.approximately(
			getRankedAverage([0.9, 0.5, 0.5], RANK_WEIGHTS.Ps, 0.9),
			0.5,
			1e-9,
		);
	});
});

describe("getPassingHelp", () => {
	test("same for any number of players with the same teammates", () => {
		const expected = getPassingHelp([0.7, 0.7, 0.7, 0.7, 0.7], 0.7);
		for (const numPlayers of range(2, 11)) {
			assert.approximately(
				getPassingHelp(
					Array.from({ length: numPlayers }, () => 0.7),
					0.7,
				),
				expected,
				1e-9,
			);
		}
	});

	test("nothing in 1 on 1", () => {
		assert.strictEqual(getPassingHelp([0.9], 0.9), 0);
	});
});
