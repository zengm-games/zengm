import { afterAll, assert, beforeAll, test } from "vitest";
import { POSITION_COUNTS } from "../../../common/constants.ts";
import { DEFAULT_LEVEL } from "../../../common/budgetLevels.ts";
import type { Player } from "../../../common/types.ts";
import { last } from "../../../common/utils.ts";
import { mockIDBLeague, resetCache, resetG } from "../../../test/helpers.ts";
import { idb } from "../../db/index.ts";
import { g, helpers } from "../../util/index.ts";
import { player, team } from "../index.ts";
import { RosterFitCalculator } from "./rosterFit.ts";

const ELITE_QB_TID = 0;
const WEAK_QB_TID = 1;
const SELLER_TID = 2;

// Every team has average players at every position, except for its QBs
const qbValues = (tid: number) => {
	if (tid === ELITE_QB_TID) {
		return [80, 50, 45];
	}
	if (tid === WEAK_QB_TID) {
		return [40, 38, 35];
	}
	if (tid === SELLER_TID) {
		return [75, 70, 68];
	}
	return [60, 50, 45];
};

const pids: Record<string, number> = {};

beforeAll(async () => {
	resetG();
	const season = g.get("season");
	const teams = helpers.getTeamsDefault().map(team.generate);

	const players: Player[] = [];
	let pid = 0;
	const addPlayer = (tid: number, pos: string, value: number) => {
		const p = player.generate(
			tid,
			25,
			season - 5,
			true,
			DEFAULT_LEVEL,
		) as Player;
		p.pid = pid;
		last(p.ratings).pos = pos;
		p.value = value;
		players.push(p);
		pid += 1;
		return p;
	};

	for (const t of teams) {
		for (const [pos, count] of Object.entries(POSITION_COUNTS)) {
			if (pos === "QB") {
				for (const [i, value] of qbValues(t.tid).entries()) {
					const p = addPlayer(t.tid, pos, value);
					pids[`${t.tid}-QB${i + 1}`] = p.pid;
				}
			} else {
				for (let i = 0; i < count; i++) {
					addPlayer(t.tid, pos, 50 - 2 * i);
				}
			}
		}
	}

	await resetCache({ players, teams });
	idb.league = mockIDBLeague();
});

afterAll(() => {
	// @ts-expect-error
	idb.league = undefined;
	resetG();
});

const getPlayer = async (key: string) =>
	(await idb.cache.players.get(pids[key]!))!;

test("a team with a better starter has less use for an incoming QB", async () => {
	const rosterFit = new RosterFitCalculator();
	const qb = await getPlayer(`${SELLER_TID}-QB2`);

	const eliteFits = await rosterFit.getTradeFits(ELITE_QB_TID, [qb], []);
	const weakFits = await rosterFit.getTradeFits(WEAK_QB_TID, [qb], []);

	assert.isBelow(eliteFits.get(qb.pid)!, 1);
	assert.strictEqual(weakFits.get(qb.pid), 1);
});

test("fit is computed after outgoing players leave", async () => {
	const rosterFit = new RosterFitCalculator();
	const qb = await getPlayer(`${SELLER_TID}-QB2`);

	const fits = await rosterFit.getTradeFits(
		ELITE_QB_TID,
		[qb],
		[pids[`${ELITE_QB_TID}-QB1`]!],
	);

	assert.strictEqual(fits.get(qb.pid), 1);
});

test("a second incoming QB counts as a backup to the first", async () => {
	const rosterFit = new RosterFitCalculator();
	const qb1 = await getPlayer(`${SELLER_TID}-QB1`);
	const qb2 = await getPlayer(`${SELLER_TID}-QB2`);

	const fits = await rosterFit.getTradeFits(WEAK_QB_TID, [qb2, qb1], []);

	assert.strictEqual(fits.get(qb1.pid), 1);
	assert.isBelow(fits.get(qb2.pid)!, 1);
});

test("a QB with a good teammate at QB would help a typical team more than his own, unlike a starter with a weak backup", async () => {
	const rosterFit = new RosterFitCalculator();
	const backup = await getPlayer(`${SELLER_TID}-QB2`);
	const starter = await getPlayer(`${ELITE_QB_TID}-QB1`);

	assert.isAbove(
		await rosterFit.getTypicalTeamOvrDiff(backup),
		await rosterFit.getTeamOvrDiff(backup, SELLER_TID),
	);
	assert.isBelow(
		await rosterFit.getTypicalTeamOvrDiff(starter),
		await rosterFit.getTeamOvrDiff(starter, ELITE_QB_TID),
	);
});
