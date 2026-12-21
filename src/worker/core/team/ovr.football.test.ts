import { assert, test } from "vitest";
import { POSITION_COUNTS } from "../../../common/constants.ts";
import {
	getReplacementValues,
	ovr,
	prepareWholeRoster,
} from "./ovr.football.ts";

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

const replacementValues = { QB: 60, OL: 62, K: 50 };

// Each player counts for his value over replacement
const overReplacement = (
	players: typeof roster,
	replacementValues: Record<string, number>,
) =>
	players.map((p) =>
		makePlayer(
			p.ratings.pos,
			Math.max(p.value - (replacementValues[p.ratings.pos] ?? 0), 0),
		),
	);

test.each([
	["without replacement values", undefined],
	["counting value over replacement", replacementValues],
])(
	"getDiff matches the change in whole roster ovr, %s",
	(_, replacementValues) => {
		const prepared = prepareWholeRoster(roster, replacementValues);
		const rated = (players: typeof roster) =>
			replacementValues ? overReplacement(players, replacementValues) : players;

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
					wholeRosterOvr(rated([...remaining, p])) -
						wholeRosterOvr(rated(remaining)),
					1e-9,
				);
			}
		}
	},
);

test("a player at or below replacement adds nothing, even to an empty position", () => {
	const noKs = roster.filter((p) => p.ratings.pos !== "K");
	const prepared = prepareWholeRoster(noKs, replacementValues);

	assert.strictEqual(prepared.getDiff(makePlayer("K", 50)), 0);
	assert.strictEqual(prepared.getDiff(makePlayer("K", 40)), 0);
	assert.isAbove(prepared.getDiff(makePlayer("K", 60)), 0);
});

test("getReplacementValues moves smoothly from twice the league's starters toward the worst player", () => {
	// 1 starter per team at QB, K, and P, so 2 starters league-wide
	const numTeams = 2;
	const players = [
		// Enough players for index 4, twice the starters
		...[90, 80, 70, 60, 50, 40, 30].map((value) => makePlayer("QB", value)),
		// Too few for index 4, so index (2 + 5) / 2 = 3.5, between 30 and 20
		...[60, 50, 40, 30, 20].map((value) => makePlayer("K", value)),
		// Fewer players than starters, so the worst one
		...[50].map((value) => makePlayer("P", value)),
	];

	const replacementValues = getReplacementValues(players, numTeams);
	assert.strictEqual(replacementValues.QB, 50);
	assert.closeTo(replacementValues.K!, 25, 1e-9);
	assert.strictEqual(replacementValues.P, 50);
	// Nobody at the position
	assert.strictEqual(replacementValues.TE, 0);
});
