import { describe, expect, test } from "vitest";
import { countPickablePlayers } from "./eightyTwoZeroDraftHelpers.ts";

const players = [
	{ p: { srID: "a" }, locked: true },
	{ p: { srID: "b" }, locked: true },
	{ p: { srID: "c" }, locked: true },
	{ p: { srID: "d" }, locked: false },
	{ p: { srID: "e" }, locked: false },
];

describe("countPickablePlayers", () => {
	test("counts only unlocked non-duplicate players by srID", () => {
		expect(countPickablePlayers(players, [{ p: { srID: "d" } }])).toBe(1);
	});

	test("counts only unlocked non-duplicate players by pid when srID is absent", () => {
		const leaguePlayers = [
			{ p: { pid: 1 }, locked: true },
			{ p: { pid: 2 }, locked: false },
			{ p: { pid: 3 }, locked: false },
		];
		expect(countPickablePlayers(leaguePlayers, [{ p: { pid: 2 } }])).toBe(1);
	});
});
