import { assert, beforeEach, describe, test } from "vitest";
import { PHASE } from "../../../common/constants.ts";
import { resetG } from "../../../test/helpers.ts";
import { g } from "../../util/index.ts";
import {
	getDevelopmentPtModifier,
	isDevelopingYoungPlayers,
} from "./developYoungPlayers.ts";

describe("isDevelopingYoungPlayers", () => {
	const aiTeam = { tid: 5, strategy: "rebuilding" } as const;
	const bad = { won: 10, lost: 20 };
	const good = { won: 20, lost: 10 };

	beforeEach(() => {
		resetG();
		g.setWithoutSavingToDB("phase", PHASE.REGULAR_SEASON);
	});

	test("only bad teams that are rebuilding", () => {
		assert.isTrue(isDevelopingYoungPlayers(aiTeam, bad));
		assert.isTrue(isDevelopingYoungPlayers(aiTeam, { won: 0, lost: 0 }));
		assert.isFalse(isDevelopingYoungPlayers(aiTeam, good));
		assert.isFalse(
			isDevelopingYoungPlayers({ tid: 5, strategy: "contending" }, bad),
		);

		// Like in an exhibition game
		assert.isFalse(isDevelopingYoungPlayers({ tid: 5 }, bad));
	});

	test("not in the playoffs", () => {
		g.setWithoutSavingToDB("phase", PHASE.PLAYOFFS);
		assert.isFalse(isDevelopingYoungPlayers(aiTeam, bad));
	});

	test("not for the user's team, except in spectator mode", () => {
		const userTeam = { tid: g.get("userTid"), strategy: "rebuilding" } as const;
		assert.isFalse(isDevelopingYoungPlayers(userTeam, bad));

		g.setWithoutSavingToDB("spectator", true);
		assert.isTrue(isDevelopingYoungPlayers(userTeam, bad));
	});
});

test("getDevelopmentPtModifier only helps young players", () => {
	assert(getDevelopmentPtModifier(20) > getDevelopmentPtModifier(24));
	assert(getDevelopmentPtModifier(24) > 1);
	assert.strictEqual(getDevelopmentPtModifier(25), 1);
	assert.strictEqual(getDevelopmentPtModifier(35), 1);
});
