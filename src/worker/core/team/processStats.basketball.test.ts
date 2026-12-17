import { assert, beforeAll, describe, test } from "vitest";
import { resetG } from "../../../test/helpers.ts";
import processStats from "./processStats.basketball.ts";

const process = (ts: any, stats: string[], statType: any = "perGame") =>
	processStats(ts, stats as any, false, statType);

const modern = {
	gp: 2,
	min: 480,
	fg: 80,
	fga: 170,
	tp: 20,
	tpa: 60,
	ft: 30,
	fta: 40,
	orb: 20,
	drb: 60,
	tov: 26,
	pts: 210,
	oppFg: 76,
	oppFga: 172,
	oppTp: 18,
	oppTpa: 58,
	oppFt: 30,
	oppFta: 38,
	oppOrb: 22,
	oppDrb: 64,
	oppTov: 28,
	oppPts: 200,
};

// Like 1965 - trb but no orb/drb, and only pts for the opponent
const historical = {
	gp: 2,
	min: 480,
	fg: 80,
	fga: 160,
	ft: 50,
	fta: 60,
	trb: 120,
	pts: 210,
	oppPts: 200,
};

beforeAll(() => {
	resetG();
});

describe("modern stats", () => {
	test("rebounds are added up", () => {
		assert.deepStrictEqual(process(modern, ["trb", "oppTrb"]), {
			trb: 40,
			oppTrb: 43,
			playoffs: false,
		});
	});

	test("2 pointers exclude 3 pointers", () => {
		assert.deepStrictEqual(process(modern, ["2p", "opp2pa"], "totals"), {
			"2p": 60,
			opp2pa: 114,
			playoffs: false,
		});
	});

	test("possession based stats are numbers", () => {
		const row = process(modern, ["poss", "pace", "ortg", "drtg", "nrtg"]);
		assert.closeTo(row.nrtg, row.ortg - row.drtg, 1e-9);
		assert.closeTo(row.pace, row.poss / 2, 1e-9);
	});
});

describe("stats that were not tracked yet", () => {
	test("stats with enough data are still calculated", () => {
		assert.deepStrictEqual(
			process(historical, ["trb", "2p", "efg", "fgp", "mov", "pts", "oppPts"]),
			{
				trb: 60,
				"2p": 40,
				efg: 50,
				fgp: 50,
				mov: 5,
				pts: 105,
				oppPts: 100,
				playoffs: false,
			},
		);
	});

	test("everything else is undefined, rather than 0 or NaN", () => {
		const stats = [
			"orb",
			"tov",
			"tp",
			"tpp",
			"tpar",
			"tovp",
			"orbp",
			"drbp",
			"poss",
			"pace",
			"ortg",
			"drtg",
			"nrtg",
			"oppTrb",
			"oppFg",
			"opp2p",
			"opp2pp",
			"oppEfg",
			"oppTovp",
			"oppFtpFga",
			"dd",
		];
		for (const statType of ["perGame", "totals"]) {
			const row = process(historical, stats, statType);
			for (const stat of stats) {
				assert.strictEqual(row[stat], undefined, `${statType} ${stat}`);
			}
		}
	});
});
