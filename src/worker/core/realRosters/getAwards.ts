import { PHASE, PLAYER, REAL_PLAYERS_INFO } from "../../../common/constants.ts";
import { groupByUnique, omit, assertDefined } from "../../../common/utils.ts";
import type {
	AwardInfoIndividual,
	Awards,
	GetLeagueOptionsReal,
	TeamSeasonWithoutKey,
} from "../../../common/types.ts";
import type formatPlayerFactory from "./formatPlayerFactory.ts";
import type formatScheduledEvents from "./formatScheduledEvents.ts";
import type genPlayoffSeries from "./genPlayoffSeries.ts";
import type { Basketball } from "./loadData.basketball.ts";
import { getAwardsBySeason } from "./awards.ts";

type Teams = ReturnType<typeof formatScheduledEvents>["initialTeams"];

type SeasonPlayoffSeries = ReturnType<typeof genPlayoffSeries>;

type Player = ReturnType<Awaited<ReturnType<typeof formatPlayerFactory>>>;

// Like processAwards, playoff series awards are grouped by the series the winner played in
const getPlayoffSeriesGroup = (
	seasonPlayoffSeries: SeasonPlayoffSeries | undefined,
	roundIndex: number,
	tid: number | undefined,
): AwardInfoIndividual["group"] => {
	const series = seasonPlayoffSeries?.series
		.at(roundIndex)
		?.find(
			(series) =>
				series.home.tid === tid || (series.away && series.away.tid === tid),
		);
	if (series?.away) {
		return {
			type: "playoffSeries",
			tids: [series.home.tid, series.away.tid],
		};
	}
};

const getAwards = (
	awards: Basketball["awards"],
	players: Player[],
	teams: Teams,
	playoffSeries: SeasonPlayoffSeries[] | undefined,
	options: GetLeagueOptionsReal,
) => {
	if (
		(options.realStats !== "all" && options.phase <= PHASE.PLAYOFFS) ||
		options.randomDebuts
	) {
		return;
	}

	const awardsBySeason = getAwardsBySeason(awards);
	const playersBySlug = groupByUnique(players, "srID");

	const seasonsRange: [number, number] = [
		options.realStats === "all"
			? REAL_PLAYERS_INFO!.MIN_SEASON
			: options.season,
		options.season - 1,
	];
	if (options.phase > PHASE.PLAYOFFS) {
		seasonsRange[1] += 1;
	}

	const allAwards = [];

	const bestRecordInfoBySeason: Record<
		number,
		{
			bestRecord: TeamSeasonWithoutKey;
			bestRecordConfs: Map<number, TeamSeasonWithoutKey>;
			bestRecordDivs: Map<number, TeamSeasonWithoutKey>;
		}
	> = {};

	for (const t of teams) {
		if (!t.seasons) {
			continue;
		}
		for (const teamSeason of t.seasons) {
			const { cid, did, season } = teamSeason;

			if (options.realStats === "all" || options.season === season) {
				if (!bestRecordInfoBySeason[season]) {
					bestRecordInfoBySeason[season] = {
						bestRecord: teamSeason,
						bestRecordConfs: new Map(),
						bestRecordDivs: new Map(),
					};
				} else {
					if (teamSeason.won > bestRecordInfoBySeason[season].bestRecord.won) {
						bestRecordInfoBySeason[season].bestRecord = teamSeason;
					}
				}

				const bestRecordConf =
					bestRecordInfoBySeason[season].bestRecordConfs.get(cid);
				if (!bestRecordConf || teamSeason.won > bestRecordConf.won) {
					bestRecordInfoBySeason[season].bestRecordConfs.set(cid, teamSeason);
				}

				const bestRecordDiv =
					bestRecordInfoBySeason[season].bestRecordDivs.get(did);
				if (!bestRecordDiv || teamSeason.won > bestRecordDiv.won) {
					bestRecordInfoBySeason[season].bestRecordDivs.set(did, teamSeason);
				}
			}
		}
	}

	for (let season = seasonsRange[0]; season <= seasonsRange[1]; season++) {
		const seasonAwards = awardsBySeason.get(season) ?? [];
		const seasonPlayoffSeries = playoffSeries?.find(
			(row) => row.season === season,
		);

		const getPidAndTid = (slug: string) => {
			const p = playersBySlug[slug];
			assertDefined(p);
			const stats = p.stats?.findLast((row) => row.season === season);
			if (!stats) {
				console.log("tid not found", season, slug, p);
			}
			return {
				pid: p.pid,
				tid: stats?.tid ?? PLAYER.DOES_NOT_EXIST,
			};
		};

		const builtInAwards: Awards["awards"] = seasonAwards.map((seasonAward) => {
			const common = omit(seasonAward.setting, ["group"]);

			if (seasonAward.type === "individual") {
				const award: AwardInfoIndividual = {
					...common,
					numTeams: undefined,

					// Array.from rather than map, so missing ranks become empty objects. Only one winner per rank, any co-winners are just in player.awards.
					winner: Array.from(seasonAward.slugsByRank, (slugs) => {
						const slug = slugs?.[0];
						return slug === undefined ? {} : getPidAndTid(slug);
					}),
				};

				if (typeof award.statRange === "number") {
					const group = getPlayoffSeriesGroup(
						seasonPlayoffSeries,
						award.statRange,
						award.winner[0]?.tid,
					);
					if (group) {
						award.group = group;
					}
				}

				return award;
			}

			return {
				...common,
				numTeams: seasonAward.setting.numTeams,
				winner: Array.from(seasonAward.slugsByTeam, (slugs) =>
					(slugs ?? []).map(getPidAndTid),
				),
			};
		});

		const getBestTids = (record: Map<number, TeamSeasonWithoutKey>) => {
			const output: Record<number, number> = {};
			for (const [key, t] of record) {
				output[key] = t.tid;
			}

			return output;
		};

		const bestRecordInfo = bestRecordInfoBySeason[season]!;

		const awards: Awards = {
			season,
			bestRecord: bestRecordInfo.bestRecord.tid,
			bestRecordConfs: getBestTids(bestRecordInfo.bestRecordConfs),
			bestRecordDivs: getBestTids(bestRecordInfo.bestRecordDivs),

			awards: builtInAwards,
		};

		allAwards.push(awards);
	}

	return allAwards;
};

export default getAwards;
