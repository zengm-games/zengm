import { bySport } from "../../../common/sportFunctions.ts";
import playThroughInjuriesFactor from "../../../common/playThroughInjuriesFactor.ts";
import type { PlayerInjury } from "../../../common/types.ts";
import * as ovrBaseball from "./ovr.baseball.ts";
import * as ovrBasketball from "./ovr.basketball.ts";
import * as ovrFootball from "./ovr.football.ts";
import * as ovrHockey from "./ovr.hockey.ts";

// Which players count: the ones who typically play in a game (starters), the ones behind them (bench), or both
export type Depth = "starters" | "bench" | "all";

type Player = {
	injury: PlayerInjury;
	ratings: {
		ovr: number;
		ovrs?: Record<string, number> | undefined;
		pos: string;
	};
	value: number;
};

type Options = {
	// When defined, only healthy players and players playing through injury are included
	accountForInjuredPlayers?: {
		numDaysInFuture: number;
		playThroughInjuries: [number, number];
	};
	// Which players count. Defaults to the ones used in normal team ovr: all in basketball, otherwise the starters, plus the backup goalie in hockey since he starts some games. Bench players get decreasing weights.
	depth?: Depth;
	onlyPos?: string;
	playoffs?: boolean;
	rating?: string;
	// Rate players by value (which includes potential) rather than their current ovr at their position. Ignored in basketball.
	useValue?: boolean;
};

// onlyPos is used for position-specific rankings
// depth "all" and useValue together are used for computing team value of the whole roster, like for determining who to draft or sign
const ovr = (players: Player[], options: Options = {}) => {
	let players2;
	if (options.accountForInjuredPlayers) {
		const { numDaysInFuture, playThroughInjuries } =
			options.accountForInjuredPlayers;
		const currentPlayThroughInjuries =
			playThroughInjuries[options.playoffs ? 1 : 0];

		players2 = [];
		for (const p of players) {
			const gamesRemaining = p.injury.gamesRemaining - numDaysInFuture;
			if (gamesRemaining <= 0) {
				players2.push(p);
			} else if (gamesRemaining <= currentPlayThroughInjuries) {
				// Adjust for playing through injury
				const injuryFactor = playThroughInjuriesFactor(gamesRemaining);
				const p2 = { ...p };
				p2.ratings = { ...p2.ratings };
				p2.ratings.ovr *= injuryFactor;
				if (p2.ratings.ovrs) {
					for (const key of Object.keys(p2.ratings.ovrs)) {
						p2.ratings.ovrs[key]! *= injuryFactor;
					}
				}
				players2.push(p2);
			}
		}
	} else {
		players2 = players;
	}

	return bySport<(players: Player[], options: Options) => number>({
		baseball: ovrBaseball.ovr,
		basketball: ovrBasketball.ovr,
		football: ovrFootball.ovr,
		hockey: ovrHockey.ovr,
	})(players2, options);
};

export default ovr;

export const prepareWholeRoster = bySport({
	baseball: ovrBaseball.prepareWholeRoster,
	basketball: undefined,
	football: ovrFootball.prepareWholeRoster,
	hockey: ovrHockey.prepareWholeRoster,
});

type DepthPlayer = Player & { ratings: { [key: string]: unknown } };

// Players in the order they count towards the part of team ovr from one of TEAM_OVR_RANK_KEYS (a position, or a rating in basketball), with the value used for each. The first numStarters of them are the starters, and the rest are the bench.
export const getDepth = <P extends DepthPlayer>(
	players: P[],
	key: string,
): { numStarters: number; players: { p: P; value: number }[] } =>
	bySport({
		baseball: () => ovrBaseball.getDepth(players, key),
		basketball: () => ovrBasketball.getDepth(players, key),
		football: () => ovrFootball.getDepth(players, key),
		hockey: () => ovrHockey.getDepth(players, key),
	})();
