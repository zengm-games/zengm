import { assert, beforeAll, test } from "vitest";
import { POSITION_COUNTS } from "../../../common/constants.ts";
import { makeSeededRandom } from "../../../common/random.ts";
import { resetG } from "../../../test/helpers.ts";
import { ovr, prepareWholeRoster } from "./ovr.baseball.ts";

beforeAll(() => {
	resetG();
});

const positions = Object.keys(POSITION_COUNTS);

// Players can count at other positions, at a lower rating that depends on the position
const makePlayer = (pos: string, value: number) => ({
	value,
	ratings: {
		ovr: value,
		ovrs: Object.fromEntries(
			positions.map((pos2, i) => [
				pos2,
				pos2 === pos ? value : value - 5 - (i % 4) * 5,
			]),
		),
		pos,
	},
});

const roster = Object.entries(POSITION_COUNTS).flatMap(([pos, count], i) =>
	Array.from({ length: Math.ceil(count) }, (_, j) =>
		makePlayer(pos, 70 - 3 * j + (i % 5)),
	),
);

const wholeRosterOvr = (players: typeof roster) =>
	ovr(players, { depth: "all", useValue: true });

test("getDiff matches the change in whole roster ovr", () => {
	const prepared = prepareWholeRoster(roster);

	const sps = roster.filter((p) => p.ratings.pos === "SP");
	const ss = roster.filter((p) => p.ratings.pos === "SS");
	const excludedSets = [[], [sps[0]!], [ss[0]!, sps[1]!]];

	const candidates = [
		makePlayer("SP", 80),
		makePlayer("SS", 60),
		makePlayer("C", 75),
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

test("getDiff matches the change in whole roster ovr for random rosters of any size", () => {
	const random = makeSeededRandom(1);
	const randInt = (min: number, max: number) =>
		min + Math.floor(random() * (max - min + 1));

	// Small ranges, so there are many ties
	const makeRandomPlayer = () => {
		const pos = positions[randInt(0, positions.length - 1)]!;
		const value = randInt(40, 60);
		return {
			value,
			ratings: {
				ovr: value,
				ovrs: Object.fromEntries(
					positions.map((pos2) => [
						pos2,
						pos2 === pos ? value : randInt(20, value),
					]),
				),
				pos,
			},
		};
	};

	for (let size = 0; size <= 30; size++) {
		for (let i = 0; i < 5; i++) {
			const players = Array.from({ length: size }, makeRandomPlayer);
			const prepared = prepareWholeRoster(players);
			for (let j = 0; j < 20; j++) {
				const p = makeRandomPlayer();
				assert.closeTo(
					prepared.getDiff(p),
					wholeRosterOvr([...players, p]) - wholeRosterOvr(players),
					1e-9,
				);
			}
		}
	}
});
