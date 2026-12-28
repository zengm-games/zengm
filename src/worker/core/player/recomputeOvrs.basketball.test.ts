import { assert, beforeAll, test } from "vitest";
import { PLAYER } from "../../../common/constants.ts";
import { last } from "../../../common/utils.ts";
import { DEFAULT_LEVEL } from "../../../common/budgetLevels.ts";
import { resetCache, resetG } from "../../../test/helpers.ts";
import { idb } from "../../db/index.ts";
import { g } from "../../util/index.ts";
import { league, player } from "../index.ts";

const RETIRED_PID = 2;

beforeAll(async () => {
	resetG();
	const players = [];
	for (const tid of [0, PLAYER.UNDRAFTED, PLAYER.RETIRED]) {
		const p = player.generate(tid, 25, 2016, false, DEFAULT_LEVEL);
		const ratings = last(p.ratings) as any;
		ratings.tp = 90;
		ratings.season = g.get("season");
		await player.develop(p, 0);
		players.push(p);
	}
	await resetCache({ players });
});

test("changing the three point settings updates ovr of current players", async () => {
	const getOvrs = async () =>
		(await idb.cache.players.getAll()).map((p) => last(p.ratings).ovr);
	const before = await getOvrs();

	await league.setGameAttributes({ threePointers: false });
	const after = await getOvrs();
	for (const pid of [0, 1]) {
		assert(after[pid]! < before[pid]!);
	}
	assert.strictEqual(after[RETIRED_PID], before[RETIRED_PID]);

	await league.setGameAttributes({ threePointers: true });
	assert.deepStrictEqual(await getOvrs(), before);
});
