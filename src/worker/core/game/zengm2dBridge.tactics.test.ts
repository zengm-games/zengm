import { assert, beforeAll, test } from "vitest";
import { COMPOSITE_WEIGHTS } from "../../../common/constants.ts";
import { resetG } from "../../../test/helpers.ts";
import { player, team } from "../index.ts";
import zengm2dResult, {
	simulateFromReplay,
} from "./zengm2dBridge.basketball.ts";
import type { TeamTactics } from "../../../common/tactics.ts";

const makePlayer = (pid: number, strength: number) => {
	const stat: Record<string, number> = {};
	for (const key of player.stats.raw) {
		if (key !== "minAvailable") {
			stat[key] = 0;
		}
	}
	const compositeRating: Record<string, number> = {};
	for (const key of Object.keys(COMPOSITE_WEIGHTS)) {
		compositeRating[key] = 0.5 + strength;
	}
	return {
		id: pid,
		name: `Player ${pid}`,
		pos: "PG",
		jerseyNumber: pid,
		heightInMeters: 2,
		injured: false,
		newInjury: false,
		injury: { gamesRemaining: 0, playingThrough: false },
		skills: [],
		compositeRating,
		stat,
	};
};

const makeTeam = (tid: number, strength: number, tactics?: TeamTactics) => {
	const stat: Record<string, any> = {};
	for (const key of team.stats.raw) {
		if (!key.startsWith("opp")) {
			stat[key] = 0;
		}
	}
	stat.ba = 0;
	stat.ptsQtrs = [0];
	return {
		id: tid,
		abbrev: `T${tid}`,
		region: `Region ${tid}`,
		name: `Team ${tid}`,
		ovr: 50,
		won: 10,
		lost: 5,
		tied: undefined,
		otl: undefined,
		pace: 100,
		stat,
		...(tactics ? { tactics } : {}),
		player: Array.from({ length: 10 }, (_, i) =>
			makePlayer(tid * 100 + i, strength),
		),
	};
};

const run = (gid: number, homeTactics?: TeamTactics) =>
	zengm2dResult({
		gid,
		day: 7,
		teams: [makeTeam(0, 0.1, homeTactics), makeTeam(1, 0)],
		homeCourtFactor: 1,
		neutralSite: false,
	});

const homeTactics: TeamTactics = {
	offense: {
		tempo: 95,
		shotProfile: { threePointer: 2, atRim: 0.6, lowPost: 0.6, midRange: 0.6 },
		pickAndRollRate: 16,
		ballMovement: 80,
		activeSet: "Five Out",
	},
	defense: {
		coverage: { drop: 10, switch: 90, ice: 10 },
		stopperPid: 2,
	},
};

beforeAll(() => {
	resetG();
});

test("les tactiques d'equipe sont transmises au moteur", async () => {
	const neutral = await run(60);
	const tactical = await run(60, homeTactics);

	// Le comportement change : le hasard est le meme mais les plans/decisions
	// different, donc les stats et le simHash different.
	assert.notDeepEqual(
		tactical.team.map((t: any) => t.stat),
		neutral.team.map((t: any) => t.stat),
	);
	assert.deepStrictEqual(tactical.zengm2d.tactics, { home: homeTactics });
	assert.strictEqual(neutral.zengm2d.tactics, undefined);
});

test("le rejeu 2D utilise les memes tactiques et reproduit le match", async () => {
	const original = await run(61, homeTactics);
	const descriptor = original.zengm2d;
	assert.ok(descriptor);
	const replayed = simulateFromReplay(descriptor);
	assert.strictEqual(replayed.simHash, descriptor.simHash);
	assert.deepStrictEqual(
		replayed.boxScore.teams.map((t) => t.pts),
		original.team.map((t: any) => t.stat.pts),
	);
});
