import { afterEach, assert, beforeAll, describe, test } from "vitest";
import { resetCache, resetG } from "../../../test/helpers.ts";
import { player } from "../index.ts";
import genJerseyNumber, {
	isJerseyNumberAllowedForPos,
} from "./genJerseyNumber.ts";
import { DEFAULT_LEVEL } from "../../../common/budgetLevels.ts";
import { g } from "../../util/index.ts";
import type { JerseyNumbers } from "../../../common/types.ts";
import { range } from "../../../common/utils.ts";

beforeAll(async () => {
	resetG();
	await resetCache({
		players: [],
	});
});

afterEach(() => {
	g.setWithoutSavingToDB("jerseyNumbers", undefined);
});

test("player with no stats", async () => {
	const p = player.generate(0, 25, 2020, true, DEFAULT_LEVEL);
	const jerseyNumber = await genJerseyNumber(p);
	assert.strictEqual(typeof jerseyNumber, "string");
});

test("player with stats containing no jersey number", async () => {
	const p = player.generate(0, 25, 2020, true, DEFAULT_LEVEL);
	p.stats = [{}] as typeof p.stats;
	const jerseyNumber = await genJerseyNumber(p);
	assert.strictEqual(typeof jerseyNumber, "string");
});

describe("custom jerseyNumbers setting", () => {
	const jerseyNumbers: JerseyNumbers = {
		// "B" is so rare that it should never be picked when weights are used
		default: { A: 1, B: 1e-12 },
		positions: {
			X: { "7": 1, "8": 1 },
		},
	};

	const makePlayer = (pos: string, jerseyNumber?: string) => ({
		tid: 0,
		jerseyNumber,
		ratings: [{ pos }] as [{ pos: string }],
		stats: [],
	});

	const gen = (
		pos: string,
		taken: string[],
		retired: string[] = [],
		prevJerseyNumber?: string,
	) => {
		g.setWithoutSavingToDB("jerseyNumbers", jerseyNumbers);
		return genJerseyNumber(makePlayer(pos, prevJerseyNumber), taken, retired);
	};

	test("position numbers are strict", async () => {
		for (let i = 0; i < 50; i++) {
			assert.include(["7", "8"], await gen("X", []));
		}
		assert.strictEqual(await gen("X", ["7"]), "8");
		assert.strictEqual(await gen("X", [], ["8"]), "7");
	});

	test("position without its own numbers uses weighted default", async () => {
		for (let i = 0; i < 50; i++) {
			assert.strictEqual(await gen("Y", []), "A");
		}
	});

	test("falls back to default numbers with uniform probability when position numbers are taken", async () => {
		const seen = new Set();
		for (let i = 0; i < 200; i++) {
			const jerseyNumber = await gen("X", ["7", "8"]);
			assert.include(["A", "B"], jerseyNumber);
			seen.add(jerseyNumber);
		}
		assert.strictEqual(seen.size, 2);

		assert.strictEqual(await gen("X", ["7", "A"], ["8"]), "B");
	});

	test("adds a digit when all numbers in the setting are taken", async () => {
		const allTaken = ["7", "8", "A", "B"];

		const jerseyNumber = Number(await gen("X", allTaken));
		assert.isAtLeast(jerseyNumber, 100);
		assert.isBelow(jerseyNumber, 200);

		const jerseyNumber2 = Number(
			await gen("X", [...allTaken, ...range(100, 200).map(String)]),
		);
		assert.isAtLeast(jerseyNumber2, 200);
		assert.isBelow(jerseyNumber2, 300);
	});

	test("keeps previous number if available, even if not allowed for position", async () => {
		assert.strictEqual(await gen("X", [], [], "A"), "A");
		assert.include(["7", "8"], await gen("X", ["A"], [], "A"));
	});

	test("keeps previous number not in the setting only if available", async () => {
		assert.strictEqual(await gen("X", [], [], "99"), "99");
		assert.include(["7", "8"], await gen("X", ["99"], [], "99"));
	});

	test("isJerseyNumberAllowedForPos", () => {
		g.setWithoutSavingToDB("jerseyNumbers", jerseyNumbers);
		assert.isTrue(isJerseyNumberAllowedForPos("7", "X"));
		assert.isFalse(isJerseyNumberAllowedForPos("A", "X"));
		assert.isTrue(isJerseyNumberAllowedForPos("A", "Y"));
		assert.isFalse(isJerseyNumberAllowedForPos("7", "Y"));
		assert.isFalse(isJerseyNumberAllowedForPos("99", "X"));
	});
});
