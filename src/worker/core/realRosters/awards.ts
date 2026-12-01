import { defaultGameAttributes } from "../../../common/defaultGameAttributes.ts";
import type {
	AwardSettingIndividual,
	AwardSettingTeam,
	PlayerAwardBuiltIn,
} from "../../../common/types.ts";
import { groupByUnique } from "../../../common/utils.ts";
import type { Basketball } from "./loadData.basketball.ts";

type RawAward = NonNullable<Basketball["awards"][string]>[number];
type RawBuiltInAward = Extract<RawAward, { shortName: string }>;

// One award in one season's list, with winners identified by slug. Its position in that list is the award's index, both in player.awards and in that season's Awards object. Those need to match, because editing award winners finds the player awards to delete by index.
export type SeasonAward =
	| {
			type: "individual";
			setting: AwardSettingIndividual;

			// Indexed by rank - 1. Usually one slug per rank, but there are a few co-winners in the real data. Awards objects only support one winner per rank, so only the first one goes there, and the others just get the award in player.awards.
			slugsByRank: (string[] | undefined)[];
	  }
	| {
			type: "team";
			setting: AwardSettingTeam;

			// Indexed by team number - 1
			slugsByTeam: (string[] | undefined)[];
	  };

const cache = new WeakMap<Basketball["awards"], Map<number, SeasonAward[]>>();

// Builds the list of awards for each season like processAwards does in a normal league - only awards that have winners, in the order of the default award settings, and one award per series for playoff series awards
export const getAwardsBySeason = (awards: Basketball["awards"]) => {
	const cached = cache.get(awards);
	if (cached) {
		return cached;
	}

	const settingsByShortName = groupByUnique(
		defaultGameAttributes.awards,
		"shortName",
	);

	const awardsBySeason = new Map<number, SeasonAward[]>();
	for (const [slug, playerAwards] of Object.entries(awards)) {
		if (!playerAwards) {
			continue;
		}

		for (const award of playerAwards) {
			if (award.type !== undefined) {
				continue;
			}

			const setting = settingsByShortName[award.shortName];
			if (!setting) {
				throw new Error(`Unknown award ${award.shortName}`);
			}

			const seasonAwards = awardsBySeason.getOrInsert(award.season, []);
			const rankIndex = (award.rank ?? 1) - 1;

			if (setting.numTeams === undefined) {
				// Playoff series awards get a separate award for each series
				let seasonAward =
					typeof setting.statRange === "number"
						? undefined
						: seasonAwards.find((row) => row.setting === setting);
				if (!seasonAward) {
					seasonAward = {
						type: "individual",
						setting,
						slugsByRank: [],
					};
					seasonAwards.push(seasonAward);
				}
				if (seasonAward.type !== "individual") {
					throw new Error("Should never happen");
				}
				(seasonAward.slugsByRank[rankIndex] ??= []).push(slug);
			} else {
				let seasonAward = seasonAwards.find((row) => row.setting === setting);
				if (!seasonAward) {
					seasonAward = {
						type: "team",
						setting,
						slugsByTeam: [],
					};
					seasonAwards.push(seasonAward);
				}
				if (seasonAward.type !== "team") {
					throw new Error("Should never happen");
				}
				(seasonAward.slugsByTeam[rankIndex] ??= []).push(slug);
			}
		}
	}

	// Stable sort, so the separate awards for each playoff series stay in data order
	for (const seasonAwards of awardsBySeason.values()) {
		seasonAwards.sort(
			(a, b) =>
				defaultGameAttributes.awards.indexOf(a.setting) -
				defaultGameAttributes.awards.indexOf(b.setting),
		);
	}

	cache.set(awards, awardsBySeason);

	return awardsBySeason;
};

export const formatPlayerAward = (
	rawAward: RawBuiltInAward,
	slug: string,
	awardsBySeason: Map<number, SeasonAward[]>,
): PlayerAwardBuiltIn => {
	const rank = rawAward.rank ?? 1;
	const seasonAwards = awardsBySeason.get(rawAward.season) ?? [];
	const index = seasonAwards.findIndex((row) => {
		if (row.setting.shortName !== rawAward.shortName) {
			return false;
		}

		const slugs =
			row.type === "individual"
				? row.slugsByRank[rank - 1]
				: row.slugsByTeam[rank - 1];
		return slugs?.includes(slug) ?? false;
	});
	const seasonAward = seasonAwards[index];
	if (!seasonAward) {
		throw new Error(
			`Award not found: ${rawAward.season} ${rawAward.shortName} ${slug}`,
		);
	}

	const common = {
		season: rawAward.season,
		name: seasonAward.setting.name,
		shortName: seasonAward.setting.shortName,
		index,
		rank,
	};

	if (seasonAward.type === "individual") {
		const { actAs } = seasonAward.setting;
		return actAs === undefined ? common : { ...common, actAs };
	}

	return {
		...common,
		numTeams: seasonAward.setting.numTeams,
	};
};
