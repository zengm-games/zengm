import type { SeasonLeaders } from "../../../common/types.ts";
import type teamStats from "../team/stats.basketball.ts";
import { makePastAndCurrentLoader } from "./makePastAndCurrentLoader.ts";
import { mergeStats } from "./mergePastAndCurrent.basketball.ts";

// Stats that were not tracked in a season are missing. Before 1974, trb was tracked but not orb and drb
export type BasketballTeamStats = {
	gp: number;
	min?: number;
	pts: number;
	oppPts: number;
	trb?: number;
	oppTrb?: number;
} & Partial<
	Record<
		Exclude<(typeof teamStats.raw)[number], "gp" | "min" | "pts" | "oppPts">,
		number
	>
>;

export type BasketballStats = {
	seasonLeaders: Record<number, Omit<SeasonLeaders, "season" | "ratingsFuzz">>;
	stats: Record<
		string,
		{
			season: number;
			abbrev: string;
			playoffs?: true;
			jerseyNumber: string;
			gp?: number;
			gs?: number;
			min?: number;
			fg?: number;
			fga?: number;
			tp?: number;
			tpa?: number;
			ft?: number;
			fta?: number;
			orb?: number;
			drb?: number;
			ast?: number;
			tov?: number;
			stl?: number;
			blk?: number;
			pf?: number;
			pts?: number;
			per?: number;
			astp?: number;
			blkp?: number;
			drbp?: number;
			orbp?: number;
			stlp?: number;
			trbp?: number;
			usgp?: number;
			drtg?: number;
			ortg?: number;
			dws?: number;
			ows?: number;
			obpm?: number;
			dbpm?: number;
			vorp?: number;
			fgAtRim?: number;
			fgaAtRim?: number;
			fgLowPost?: number;
			fgaLowPost?: number;
			fgMidRange?: number;
			fgaMidRange?: number;
			pm?: number;
			ba?: number;
			dd?: number;
			td?: number;
			qd?: number;
			fxf?: number;
			minAvailable?: number;
			pm100?: number;
			onOff100?: number;
		}[]
	>;

	// By season, then abbrev
	teamStats: Record<
		number,
		Record<
			string,
			| {
					regularSeason?: BasketballTeamStats;
					playoffs?: BasketballTeamStats;
			  }
			| undefined
		>
	>;
};

const loadData = makePastAndCurrentLoader({
	pastUrl: __JSON_URLS.realPlayerStatsPast,
	currentUrl: __JSON_URLS.realPlayerStatsCurrent,
	merge: mergeStats,
});

export default loadData;
