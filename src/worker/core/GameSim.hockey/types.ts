import type { PlayerInjury } from "../../../common/types.ts";
import type { Position } from "../../../common/types.hockey.ts";

export type CompositeRating =
	| "pace"
	| "playmaker"
	| "power"
	| "grinder"
	| "enforcer"
	| "sniper"
	| "faceoffs"
	| "goalkeeping"
	| "blocking"
	| "scoring"
	| "penalties"
	| "endurance";

export type PlayerGameSim = {
	id: number;
	name: string;
	age: number;
	pos: string;
	valueNoPot: number;
	stat: any;
	compositeRating: any;
	skills: string[];
	injured: boolean;
	newInjury: boolean;
	injury: PlayerInjury & {
		playingThrough: boolean;
	};
	ptModifier: number;
	ovrs: Record<Position, number>;
	numConsecutiveGamesG?: number;
	seasonStats: Record<string, number>;
	energy: number;
	injuryRate: number;
};

export type PlayersOnIce = Record<Position, PlayerGameSim[]>;

export type TeamGameSim = {
	id: number;
	restInGarbageTime: boolean;
	pace: number; // mean number of possessions the team likes to have in a game
	stat: any;
	player: PlayerGameSim[];
	compositeRating: any;
	depth: Record<"F" | "D" | "G", PlayerGameSim[]>;
	synergy: {
		reb: number;
	};
};
