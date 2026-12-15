import { assert, test } from "vitest";
import { POSITION_COUNTS } from "../../../common/constants.ts";
import { ovr, prepareWholeRoster } from "./ovr.football.ts";

const makePlayer = (pos: string, value: number) => ({
	value,
	ratings: { ovr: value, pos },
});

const roster = Object.entries(POSITION_COUNTS).flatMap(([pos, count], i) =>
	Array.from({ length: count + 1 }, (_, j) =>
		makePlayer(pos, 70 - 3 * j + (i % 5)),
	),
);

const wholeRosterOvr = (players: typeof roster) =>
	ovr(players, { depth: "all", useValue: true });

test("getDiff matches the change in whole roster ovr", () => {
	const prepared = prepareWholeRoster(roster);

	const qbs = roster.filter((p) => p.ratings.pos === "QB");
	const ols = roster.filter((p) => p.ratings.pos === "OL");
	const ks = roster.filter((p) => p.ratings.pos === "K");
	const excludedSets = [
		[],
		[qbs[0]!],
		[qbs[1]!, ols[0]!, ols[3]!],
		// Every K, so there is no K left
		ks,
	];

	const candidates = [
		makePlayer("QB", 80),
		makePlayer("QB", 55),
		// Ties the existing best OL
		makePlayer("OL", ols[0]!.value),
		makePlayer("K", 40),
	];

	for (const excluded of excludedSets) {
		const remaining = roster.filter((p) => !excluded.includes(p));
		for (const p of candidates) {
			assert.closeTo(
				prepared.getDiff(p, excluded),
				wholeRosterOvr([...remaining, p]) - wholeRosterOvr(remaining),
				1e-9,
			);
		}
	}
});
