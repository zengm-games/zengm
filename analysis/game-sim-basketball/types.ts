export const PLAYER_STATS = [
	"gp",
	"min",
	"fg",
	"fga",
	"tp",
	"tpa",
	"ft",
	"fta",
	"orb",
	"drb",
	"ast",
	"stl",
	"blk",
	"tov",
	"pf",
	"pts",
] as const;

// NaN for stats that the NBA didn't record yet
export type Stats = Record<(typeof PLAYER_STATS)[number], number>;

export const emptyStats = () => {
	return Object.fromEntries(PLAYER_STATS.map((key) => [key, 0])) as Stats;
};

export const ADVANCED_STATS = ["per", "ws", "bpm", "vorp", "usgp"] as const;

export type AdvancedStats = Record<(typeof ADVANCED_STATS)[number], number>;

export type Ratings = Record<string, number>;

// Used for both real and random players, so all the metrics can be calculated the same way for both
export type PlayerSeason = {
	// Different for each player. For real players, this is the same in all of his seasons
	id: string;
	name: string;

	// On the same 0-100 scale as the hgt rating, even for real players
	hgt: number;
	age: number;
	rookie: boolean;
	stats: Stats & AdvancedStats;

	// Same as id in TeamSeason. If he played for multiple teams, this is the one he played the most for.
	team: string;

	// Including ovr. Only real players who never got any ratings don't have this.
	ratings?: Ratings;

	// Overall draft pick. Real players only
	pick?: number;
};

export type TeamSeason = {
	id: string;
	stats: Stats;
	opp: Stats;

	// Predicted by team ovr. Random players leagues only
	ovr?: number;
};

export type LeagueSeason = {
	season: number;
	players: PlayerSeason[];
	teams: TeamSeason[];
};

// Just the parts of a player object that are needed to sim games. This has to work with postMessage.
export type Player = {
	pid: number;
	tid: number;
	name: string;

	// [inches]
	height: number;

	age: number;
	rookie: boolean;
	ratings: Ratings;
	pos: string;

	// This determines playing time. The default is what an AI team would think of him.
	valueNoPot?: number;
};

export type PlayoffTeam = { regular: [number, number]; playoffs: number };

// How many games do players miss? "real" is what happened to each player in real life, which is needed to compare players and teams with real life. "game" is how it usually goes in the game, which is needed to see what league averages users will get. That's not the same, because healthy NBA players miss a lot of games these days.
export type Absences = "real" | "game";

export type Task =
	| { type: "nba" }
	| { type: "nbaCareers" }
	| { type: "careers"; seed: number; numSeasons: number }
	| { type: "season"; seed: number; numGames: number }
	| { type: "playoffs"; seed: number; players: Player[]; rounds: number }
	| {
			type: "series";
			seed: number;
			players: Player[];
			mov: Record<string, number>;
			winp: Record<string, number>;
			reps: number;
	  }
	| {
			type: "rating";
			seed: number;
			players: Player[];
			rating: string;
			numPairs: number;
	  }
	| {
			type: "lineup";
			seed: number;
			players: Player[];
			lineup: string;
			numTeams: number;
			numGames: number;
	  }
	| {
			type: "real";
			seed: number;
			league: LeagueSeason;
			absences: Absences;
			settings: Record<string, unknown>;
			numGames: number;
	  }
	| {
			type: "ovr";
			seed: number;

			// Different from the default settings
			settings: Record<string, unknown>;

			numRosters: number;
			numGames: number;

			// Normal rosters, or the same players shuffled randomly
			shuffled: boolean;
			playoffs: boolean;
	  }
	| {
			type: "tendencies";
			seed: number;
			settings: Record<string, unknown>;

			// For each team
			numGames: number;

			// Real players. The default is random ones.
			league?: LeagueSeason;
	  };

export type NbaResult = {
	// Only completed seasons
	seasons: LeagueSeason[];
	playoffTeams: Record<number, TeamSeason[]>;
	series: {
		season: number;
		ids: [string, string];
		won: [number, number];
	}[];

	// season -> id of the player
	mvps: Record<number, string>;

	// season -> settings of real players leagues that affect game sim
	settings: Record<number, Record<string, unknown>>;
};

export type SeasonResult = {
	league: LeagueSeason;
	players: Player[];
	winp: Record<string, number>;
};

export type PlayoffsResult = {
	regular: TeamSeason[];
	playoffs: TeamSeason[];

	// Average margins. The regular season is split in two halves, so noise can be separated from talent.
	teams: PlayoffTeam[];
};

export type SeriesResult = { better: number; total: number };

export type MarginResult = { sum: number; sumSquares: number; n: number };

export type RatingResult = MarginResult & {
	// Sum of the changes in predicted margin according to player and team ovr
	expected: number;
	numTeams: number;
};

export type CareerSeason = {
	season: number;
	age: number;

	// Team he played the most for
	team: string;

	// For NBA seasons with fewer than 82 games, everything here is scaled up to 82
	gp: number;
	min: number;
	per: number;
	bpm: number;
	vorp: number;
};

export type Career = {
	name: string;
	draftYear: number;

	// Overall pick, or undefined if he went undrafted
	pick?: number;

	// Only seasons when he played. Empty for draft picks who never did.
	seasons: CareerSeason[];

	// Random players only. Every season from the draft until he retired, even if he didn't play. The first one is right after he was drafted.
	ratings?: { season: number; age: number; ovr: number; pot: number }[];
};

export type History = {
	firstSeason: number;
	lastSeason: number;
	careers: Career[];
	teams: {
		season: number;
		team: string;
		mov: number;
		pts: number;
		champion: boolean;
	}[];
	mvps: { season: number; name: string; age: number }[];
};

// Everything is in typed arrays, because this is used for a lot of games
export type OvrResult = {
	// Order of the ratings
	keys: string[];

	// For each team, for each player from best to worst, each of his ratings
	ratings: Float32Array;

	// Same order, but just one number for each player: his ovr according to the current code
	ovrs: Float32Array;

	// For each game, index of the home team, index of the away team, and home team margin
	games: Float32Array;
};

export const TENDENCIES_STATS = [...PLAYER_STATS, "fgaMidRange"] as const;

export type TendenciesStats = Record<(typeof TENDENCIES_STATS)[number], number>;

// Total for all teams in the league
export type TendenciesResult = TendenciesStats & {
	// From getLeaderMinutes
	leaderMinutes: number;
};
