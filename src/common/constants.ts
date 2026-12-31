import type { SuperCol } from "./types.ts";
import * as constantsBasketball from "./constants.basketball.ts";
import type {
	CompositeWeights,
	Phase,
	DraftType,
	MoodTrait,
	Award,
	PlayerRatingKey,
	PlayerStatAttr,
	PlayerStatsTables,
	PlayerSummary,
	RealDraftRatings,
} from "./types.ts";

export const ACCOUNT_API_URL =
	__NODE_ENV === "development"
		? "http://account.basketball-gm.test"
		: "https://account.basketball-gm.com";

export const DIFFICULTY = {
	Easy: -0.25,
	Normal: 0,
	Hard: 0.25,
	Insane: 1,
};

// Whether AI teams account for how a player fits their roster (his position and the depth there) in the draft and free agency. Not in basketball, where team ovr has no positions.
export const ROSTER_FIT_BY_POSITION = false;

// Whether AI teams also account for roster fit in trades. Not in baseball, where players can count at several positions, so evaluating a roster means building a whole depth chart, which is too slow for how many times a trade is evaluated.
export const ROSTER_FIT_IN_TRADES = false;

export const LEAGUE_DATABASE_VERSION = 75;

export const NO_LOTTERY_DRAFT_TYPES = new Set<DraftType>([
	"freeAgents",
	"noLottery",
	"noLotteryReverse",
	"random",
]);

export const PHASE = {
	EXPANSION_DRAFT: -2,
	FANTASY_DRAFT: -1,
	PRESEASON: 0,
	REGULAR_SEASON: 1,
	AFTER_TRADE_DEADLINE: 2,
	PLAYOFFS: 3,
	DRAFT_LOTTERY: 4,
	DRAFT: 5,
	AFTER_DRAFT: 6,
	RESIGN_PLAYERS: 7,
	FREE_AGENCY: 8,
} satisfies Record<string, Phase>;

export const REMAINING_PLAYOFF_TEAMS_PHASES = new Set<Phase>([
	PHASE.REGULAR_SEASON,
	PHASE.AFTER_TRADE_DEADLINE,
	PHASE.PLAYOFFS,
]);

export const PHASES_WHERE_TEAMS_CAN_BE_DISABLED = new Set<Phase>([
	PHASE.PRESEASON,
	PHASE.DRAFT_LOTTERY,
	PHASE.AFTER_DRAFT,
	PHASE.RESIGN_PLAYERS,
	PHASE.FREE_AGENCY,
]);

export const PLAYER = {
	FREE_AGENT: -1,
	UNDRAFTED: -2,
	RETIRED: -3,

	// Store current draft class here during fantasy draft
	UNDRAFTED_FANTASY_TEMP: -6,

	// Used for realStats when a team has been contracted
	DOES_NOT_EXIST: -7,

	// Used for summed up season stats for multiple teams
	TOT: -8,

	// THESE ARE OBSOLETE!
	UNDRAFTED_2: -4, // Next year's draft class
	UNDRAFTED_3: -5, // Next next year's draft class
} as const;

export const PHASE_TEXT = {
	"-2": "expansion draft",
	"-1": "fantasy draft",
	"0": "preseason",
	"1": "regular season",
	"2": "regular season",
	"3": "playoffs",
	"4": "draft lottery",
	"5": "draft",
	"6": "after draft",
	"7": "re-sign players",
	"8": "free agency",
};

export const STRIPE_PUBLISHABLE_KEY =
	__NODE_ENV === "development"
		? "pk_test_Qbz0froGmHLp0dPCwHoYFY08"
		: "pk_live_Dmo7Vs6uSaoYHrFngr4lM0sa";

export const COMPOSITE_WEIGHTS: CompositeWeights =
	constantsBasketball.COMPOSITE_WEIGHTS;

export const PLAYER_GAME_STATS: {
	[key: string]: {
		name: string;
		stats: string[];
		sortBy: string[];
	};
} = constantsBasketball.PLAYER_GAME_STATS;

export const PLAYER_SUMMARY: PlayerSummary =
	constantsBasketball.PLAYER_SUMMARY;

export const PLAYER_STATS_TABLES: PlayerStatsTables =
	constantsBasketball.PLAYER_STATS_TABLES;

// Stats from PLAYER_STATS_TABLES, without "pos" which is only a column in the table and not an actual stat
export const getPlayerStatsTableStats = (
	stats: PlayerStatsTables[string]["stats"],
) => {
	return stats.filter((stat): stat is PlayerStatAttr => stat !== "pos");
};

export const RATINGS: PlayerRatingKey[] = constantsBasketball.RATINGS;

export const OVR_RESCALE_OFFSET = constantsBasketball.OVR_RESCALE_OFFSET;
export const MAX_OVR = constantsBasketball.MAX_OVR;

export const POSITION_COUNTS: Record<string, number> =
	constantsBasketball.POSITION_COUNTS;

export const POSITIONS: any[] = constantsBasketball.POSITIONS;

export const TEAM_STATS_TABLES: Record<
	string,
	{
		name: string;
		stats: string[];
		superCols?: SuperCol[];
	}
> = constantsBasketball.TEAM_STATS_TABLES;

export const TIME_BETWEEN_GAMES: string = "day";

export const MOOD_TRAITS: Record<MoodTrait, string> = {
	F: "Fame",
	L: "Loyalty",
	$: "Money",
	W: "Winning",
};

export const DEFAULT_CONFS = constantsBasketball.DEFAULT_CONFS;

export const DEFAULT_DIVS = constantsBasketball.DEFAULT_DIVS;

// Formulas that scale with the salary cap were tuned for these values, which were defaultGameAttributes.salaryCap at the time. They're frozen, because otherwise those formulas would need to be retuned whenever the default changes.
export const SALARY_CAP_SCALE = 90000;

// Some older formulas use the basketball value for every sport
export const SALARY_CAP_SCALE_LEGACY = 90000;

export const DEFAULT_STADIUM_CAPACITY: number = 25000;

export const COURT: string = "court";

export const EMAIL_ADDRESS = "jeremy@zengm.com";

export const GAME_ACRONYM: string = "BBGM";

export const GAME_NAME: string = "Basketball GM";

export const SUBREDDIT_NAME: string = "BasketballGM";

export const TWITTER_HANDLE: string = "basketball_gm";

export const FACEBOOK_USERNAME: string = "basketball.general.manager";

export const REAL_PLAYERS_INFO = {
	legends: true,
	FIRST_SEASON_WITH_ALEXNOOB_ROSTERS: 2020,
	MIN_SEASON: 1947,
	MAX_SEASON: 2027,
	MAX_PHASE: PHASE.REGULAR_SEASON as Phase,
};

export const WEBSITE_PLAY: string = "play.basketball-gm.com";

export const WEBSITE_ROOT: string = "basketball-gm.com";

export const REAL_DRAFT_RATINGS = [
	"rookie",
	"draft",
	"peak",
	"career",
	"random",
] as const;

// Default for new leagues, and also used when the setting is undefined in an existing league
export const DEFAULT_REAL_DRAFT_RATINGS: RealDraftRatings = "rookie";

export const TIEBREAKERS = {
	commonOpponentsRecord: "Common opponents record",
	confRecordIfSame: "Conference record (same conf)",
	divRecordIfSame: "Division record (same div)",
	divWinner: "Division winner",
	headToHeadRecord: "Head-to-head record",
	marginOfVictory: "Margin of victory",
	strengthOfVictory: "Strength of victory",
	strengthOfSchedule: "Strength of schedule",
	coinFlip: "Coin flip",
};

// This is only applied by default in hockey, but it's still used in all sports if "pts" are explicitly requested and there is no formula set
export const DEFAULT_POINTS_FORMULA = "2*W+OTL+T";

export const AD_DIVS = {
	mobile: "basketball-gm_mobile_leaderboard",
	leaderboard: "basketball-gm_leaderboard_atf",
	rectangle1: "basketball-gm_mrec_btf_1",
	rectangle2: "basketball-gm_mrec_btf_2",
	rail: "basketball-gm_right_rail",
};

export const DEFAULT_JERSEY: string = "jersey3";

export const JERSEYS = {
	jersey: "Plain",
	jersey2: "Bordered",
	jersey4: "Bordered 2",
	jersey3: "Solid horizontal",
	jersey5: "Pinstripes",
};

// Target: 90% in playThroughInjuriesFactor
export const DEFAULT_PLAY_THROUGH_INJURIES: [number, number] = [0, 4];

export const DAILY_SCHEDULE = `${
	TIME_BETWEEN_GAMES === "week" ? "Weekly" : "Daily"
} Schedule`;

export const ALL_STAR_GAME_ONLY: boolean = false;

export const DEFAULT_PHASE_CHANGE_REDIRECTS = [1, 3, 4, 5, 7, 8] as Phase[];

export const DEFAULT_GAME_PREDICTION = "probability";

export const EXHIBITION_GAME_SETTINGS = [
	"maxOvertimes",
	"shootoutRounds",
	"maxOvertimesPlayoffs",
	"shootoutRoundsPlayoffs",
	"dh",
	"numPlayersOnCourt",
	"foulsNeededToFoulOut",
	"numPlayersOnCourt",
	"quarterLength",
	"overtimeLength",
	"overtimeLengthPlayoffs",
	"numPeriods",
	"pace",
	"homeCourtAdvantage",
	"elam",
	"elamMinutes",
	"elamOvertime",
	"elamPoints",
	"foulsUntilBonus",
	"turnoverFactor",
	"stealFactor",
	"threePointTendencyFactor",
	"threePointAccuracyFactor",
	"twoPointAccuracyFactor",
	"ftAccuracyFactor",
	"foulRateFactor",
	"threePointers",
	"blockFactor",
	"threePointers",
	"orbFactor",
	"injuryRate",
	"assistFactor",
	"foulFactor",
	"groundFactor",
	"lineFactor",
	"flyFactor",
	"powerFactor",
	"stealFactor",
	"throwOutFactor",
	"strikeFactor",
	"balkFactor",
	"wildPitchFactor",
	"passedBallFactor",
	"hitByPitchFactor",
	"swingFactor",
	"contactFactor",
	"hitFactor",
	"errorFactor",
	"fantasyPoints",
	"passFactor",
	"rushYdsFactor",
	"passYdsFactor",
	"completionFactor",
	"scrambleFactor",
	"sackFactor",
	"fumbleFactor",
	"intFactor",
	"fgAccuracyFactor",
	"fourthDownFactor",
	"onsideFactor",
	"onsideRecoveryFactor",
	"giveawayFactor",
	"takeawayFactor",
	"blockFactor",
	"deflectionFactor",
	"saveFactor",
	"gender",
	"neutralSite",
	"scrimmageTouchbackKickoff",
	"twoPointConversions",
	"footballOvertime",
	"footballOvertimePlayoffs",
	"ghostRunner",
	"ghostRunnerPlayoffs",
] as const;

export const MOBILE_AD_BOTTOM_MARGIN = 52;

export const DEPTH_CHART_NAME: string | undefined = undefined;

// Depth chart page shown when the URL has no pos
export const DEPTH_CHART_DEFAULT_POS = "G";

export const DEFAULT_TEAM_COLORS: [string, string, string] = [
	"#000000",
	"#cccccc",
	"#ffffff",
];

// Should actually be 7, but since timeouts are only used at the end of the game currently, it's silly to have those extra 5 timeouts lying around all game
export const STARTING_NUM_TIMEOUTS: number = 2;

export const VIDEO_ADS = false;
export const VIDEO_AD_PADDING = 225 + 10 + 10;

export const SKILLS: Record<string, string> = {
	"3": "Three point shooter",
	A: "Athlete",
	B: "Ball handler",
	Di: "Interior defender",
	Dp: "Perimeter defender",
	Po: "Post scorer",
	Ps: "Passer",
	R: "Rebounder",
	V: "Volume scorer",
};

// These positions can never be a player's main position
export const NOT_REAL_POSITIONS = new Set<string>([]);

// ...but getPosByGpF can return DH, so that can show up as a player's position some places, including awards
export const NOT_REAL_POSITIONS_AWARDS = new Set<string>([]);

// Teams are ranked by the parts of their team ovr from each of these, like on the Power Rankings page. In basketball positions don't matter much, so those parts come from individual ratings instead. Otherwise it's the positions with weights in team ovr, which includes DH in baseball even though it's never a player's main position, because DH is filled from the depth chart.
export const TEAM_OVR_RANK_KEYS: string[] = RATINGS;

export const COLA_ALPHA = 1000;
export const COLA_OPT_OUT_PENALTY = 2000;

// We need to identify errors with a consistent message rather than instanceof or a custom property if they cross between ui and worker
export const ERROR_MESSAGE_ONE_TAB =
	"Your browser only supports opening a league in one tab at a time. If this league is not open in another tab, please wait a few seconds and reload.";
export const ERROR_MESSAGE_UNDEFINED_SEASON =
	"Undefined season - an error may have occurred while creating this league";
export const ERROR_MESSAGE_LEAGUE_NOT_FOUND = "League not found.";

export const TEAM_AWARD_INFO:
	| {
			byPos: false;
			numPlayersPerTeam: number;
	  }
	| {
			byPos: true;
			positions: Partial<Record<Award["showStats"], string[]>> &
				Record<"default", string[]>;
	  } = {
	byPos: false,
	numPlayersPerTeam: 5,
};
