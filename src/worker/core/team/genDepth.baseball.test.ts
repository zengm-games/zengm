import { assert, beforeAll, test } from "vitest";
import { POSITION_COUNTS } from "../../../common/constants.ts";
import { makeSeededRandom } from "../../../common/random.ts";
import type { Position } from "../../../common/types.baseball.ts";
import { resetG } from "../../../test/helpers.ts";
import {
	DEF_POSITIONS,
	DEF_POSITIONS_DH,
	getDepthDefense,
	getDepthPitchers,
	prepareDefenseStarters,
	prepareStartingPitchers,
} from "./genDepth.baseball.ts";

beforeAll(() => {
	resetG();
});

test("prepared starters match the depth chart after adding a player, for random rosters of any size", () => {
	const positions = Object.keys(POSITION_COUNTS) as Position[];
	const random = makeSeededRandom(1);
	const randInt = (min: number, max: number) =>
		min + Math.floor(random() * (max - min + 1));

	// Small ranges, so there are many ties
	const makePlayer = (pid: number) => {
		const pos = positions[randInt(0, positions.length - 1)]!;
		const ovr = randInt(40, 60);
		return {
			pid,
			ratings: {
				ovrs: Object.fromEntries(
					positions.map((pos2) => [
						pos2,
						pos2 === pos ? ovr : randInt(ovr - 20, ovr),
					]),
				) as Record<Position, number>,
				pos,
			},
		};
	};

	for (let size = 0; size <= 30; size++) {
		for (let i = 0; i < 20; i++) {
			const players = Array.from({ length: size }, (_, pid) => makePlayer(pid));
			const defense = prepareDefenseStarters(players);
			const rotation = prepareStartingPitchers(players);

			assert.deepStrictEqual(
				defense.starters,
				getDepthDefense(players, true).slice(0, 9),
			);
			assert.deepStrictEqual(
				rotation.starters,
				getDepthPitchers(players).slice(0, 5),
			);

			for (let j = 0; j < 20; j++) {
				const p = makePlayer(size);
				assert.deepStrictEqual(
					defense.getStartersWithPlayer(p),
					getDepthDefense([...players, p], true).slice(0, 9),
				);
				assert.deepStrictEqual(
					rotation.getStartersWithPlayer(p),
					getDepthPitchers([...players, p]).slice(0, 5),
				);
			}
		}
	}
});

test.each([true, false])(
	"bench player starts if he's better than a starter, dh=%s",
	(dh) => {
		const positions = Object.keys(POSITION_COUNTS) as Position[];
		const makePlayer = (
			pid: number,
			pos: Position,
			ovrs: Partial<Record<Position, number>>,
		) => ({
			pid,
			ratings: {
				ovrs: {
					...(Object.fromEntries(positions.map((pos2) => [pos2, 20])) as Record<
						Position,
						number
					>),
					...ovrs,
				},
				pos,
			},
		});

		// One good player at each position, except the catcher is bad
		const defPositions = dh ? DEF_POSITIONS_DH : DEF_POSITIONS;
		const starters = defPositions.map((pos, pid) =>
			makePlayer(pid, pos, { [pos]: pos === "C" ? 50 : 70 }),
		);

		// Initially behind the catcher because he's not a natural catcher
		const benchPlayer = makePlayer(100, "LF", { C: 60, LF: 60 });

		// Better bench player than the catcher
		const otherBenchPlayer = makePlayer(101, "RF", { RF: 55 });

		assert.deepStrictEqual(
			getDepthDefense([...starters, benchPlayer, otherBenchPlayer], dh),
			[100, ...starters.slice(1).map((p) => p.pid), 101, 0],
		);
	},
);
