import { assert, describe, test } from "vitest";
import { PHASE } from "../../../common/constants.ts";
import type {
	GetLeagueOptionsReal,
	RealDraftRatings,
} from "../../../common/types.ts";
import { getAverageProgsBetween } from "../player/averageProgs.basketball.ts";
import { ratingKeysNotHgt } from "../player/genRatingLuck.basketball.ts";
import { getRawOvr } from "../player/ovr.basketball.ts";
import getLeague from "./getLeague.ts";
import loadDataBasketball from "./loadData.basketball.ts";

const lebron = "jamesle01";

const getPlayers = async (options: Partial<GetLeagueOptionsReal>) => {
	const { players } = await getLeague({
		type: "real",
		season: 2003,
		phase: PHASE.PRESEASON,
		randomDebuts: false,
		randomDebutsKeepCurrent: false,
		realDraftRatings: "rookie",
		realStats: "none",
		includePlayers: true,
		...options,
	});
	return players!;
};

const getPlayer = async (
	slug: string,
	options: Partial<GetLeagueOptionsReal>,
) => {
	const p = (await getPlayers(options)).find((p) => p.srID === slug);
	if (!p) {
		throw new Error(`Player not found: ${slug}`);
	}
	return p;
};

const withoutSeason = ({ season, ...ratings }: { season?: number }) => ratings;

describe("draft prospect ratings", () => {
	test("rookie season, minus average progs and some luck", async () => {
		const { bios, ratings } = await loadDataBasketball();
		const rookie = ratings.find((row) => row.slug === lebron)!;
		const age = rookie.season - bios[lebron]!.bornYear;

		const p = await getPlayer(lebron, {});
		assert.strictEqual(p.draft.year, 2003);
		assert.strictEqual(p.ratings[0].hgt, rookie.hgt);

		// He was a lot better than most rookies, so some of that was probably luck. It's the same for every rating, except for rounding.
		const luck = ratingKeysNotHgt.map(
			(key) =>
				rookie[key] +
				getAverageProgsBetween(key, age, age - 1) -
				p.ratings[0][key],
		);
		assert(Math.min(...luck) > 0);
		assert(Math.max(...luck) < 3);
		assert(Math.max(...luck) - Math.min(...luck) <= 1);
	});

	test("prospects are closer to each other than rookies", async () => {
		const { bios, ratings } = await loadDataBasketball();
		const firstSeasons = new Map(
			ratings.toReversed().map((row) => [row.slug, row]),
		);
		const players = (await getPlayers({})).filter(
			(p) =>
				p.draft.year === 2003 &&
				firstSeasons.get(p.srID!)?.season === p.draft.year + 1,
		);

		const getOvrs = (p: (typeof players)[number]) => {
			const rookie = firstSeasons.get(p.srID!)!;
			const age = rookie.season - bios[p.srID!]!.bornYear;
			const withoutProgs = { ...rookie };
			for (const key of ratingKeysNotHgt) {
				withoutProgs[key] += getAverageProgsBetween(key, age, age - 1);
			}
			return {
				before: getRawOvr(withoutProgs),
				after: getRawOvr(p.ratings[0]),
			};
		};
		const spread = (values: number[]) =>
			Math.max(...values) - Math.min(...values);

		const ovrs = players.map(getOvrs);
		assert(ovrs.length > 30);
		assert(
			spread(ovrs.map((row) => row.after)) <
				spread(ovrs.map((row) => row.before)) - 1,
		);
	});

	test("already from the draft for upcoming prospects, so no change", async () => {
		const { bios, ratings } = await loadDataBasketball();
		const row = ratings.find(
			(row) => bios[row.slug]?.draftYear === row.season,
		)!;

		const p = await getPlayer(row.slug, { season: row.season - 1 });
		assert.strictEqual(p.draft.year, row.season);
		for (const key of ratingKeysNotHgt) {
			assert.strictEqual(p.ratings[0][key], row[key], key);
		}
	});

	const realDraftRatings: RealDraftRatings[] = [
		"rookie",
		"draft",
		"peak",
		"career",
	];
	for (const type of realDraftRatings) {
		test(`same before and after the draft, for ${type}`, async () => {
			const [before, after] = await Promise.all(
				[PHASE.DRAFT_LOTTERY, PHASE.AFTER_DRAFT].map((phase) =>
					getPlayer(lebron, { phase, realDraftRatings: type }),
				),
			);
			assert(before!.tid < 0);
			assert(after!.tid >= 0);
			assert.deepStrictEqual(
				withoutSeason(after!.ratings[0]),
				withoutSeason(before!.ratings[0]),
			);
		});
	}
});
