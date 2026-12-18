import type { Conf, Div, Phase, Player } from "../../../common/types.ts";
import type { ExhibitionTeam } from "../Exhibition/index.tsx";

// Keep in sync with BASIC_TEAM_KEYS
export type NewLeagueTeam = {
	tid: number;
	region: string;
	name: string;
	abbrev: string;
	pop: number;
	popRank: number;
	stadiumCapacity?: number;
	imgURL?: string;
	imgURLSmall?: string;
	colors?: [string, string, string];
	srID?: string;
	disabled?: boolean;
	jersey?: string;
	cid: number;
	did: number;

	// From UpsertTeamModal
	players?: Player[];
	usePlayers?: boolean;
	seasonInfo?: ExhibitionTeam["seasonInfo"];
	season?: number;
};

export type NewLeagueTeamWithoutRank = Omit<NewLeagueTeam, "popRank">;

export type LeagueInfo = {
	startingSeason: number;
	stores: string[];
	gameAttributes: Record<string, unknown> & {
		confs: Conf[];
		divs: Div[];
	};
	teams: NewLeagueTeamWithoutRank[];

	// Only for real players leagues. The phase can be different than the one requested, if that one is not possible.
	phase?: Phase;

	// Only for real players leagues, while a real regular season is in progress
	inProgressSeason?: {
		season: number;
		date: string;
	};
};
