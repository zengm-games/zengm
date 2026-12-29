import { afterEach, assert, beforeEach, describe, test } from "vitest";
import { range } from "../../../common/utils.ts";
import { resetG } from "../../../test/helpers.ts";
import { g } from "../../util/index.ts";
import { ovr } from "./ovr.basketball.ts";

const makeTeam = (diff = 0) =>
	range(13).map((i) => ({ ratings: { ovr: 62 - 2 * i + diff, pos: "G" } }));

describe("number of players on the court", () => {
	beforeEach(resetG);
	afterEach(resetG);

	test("typical teams have about the same ovr", () => {
		const expected = ovr(makeTeam(), {});
		for (const numPlayersOnCourt of range(1, 11)) {
			g.setWithoutSavingToDB("numPlayersOnCourt", numPlayersOnCourt);
			assert.approximately(ovr(makeTeam(), {}), expected, 10);
		}
	});

	test("better players always make a better team", () => {
		for (const numPlayersOnCourt of range(1, 11)) {
			g.setWithoutSavingToDB("numPlayersOnCourt", numPlayersOnCourt);
			for (const playoffs of [false, true]) {
				assert.isAbove(
					ovr(makeTeam(5), { playoffs }),
					ovr(makeTeam(), { playoffs }),
				);
			}
		}
	});
});
