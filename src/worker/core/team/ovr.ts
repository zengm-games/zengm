import { OVR_RESCALE_OFFSET } from "../../../common/constants.ts";
import playThroughInjuriesFactor from "../../../common/playThroughInjuriesFactor.ts";
import type { PlayerInjury } from "../../../common/types.ts";
import type { KeyDepth } from "./depthGroups.ts";
import * as ovrBasketball from "./ovr.basketball.ts";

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
	// Which players count. Defaults to the ones used in normal team ovr. "all" also counts everyone else, with decreasing weights. Ignored in basketball, where normal team ovr already counts the bench.
	depth?: "all";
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
				// Copy everything that changes, so the caller's player is untouched and can be used again, like for healthy ovr or another day
				const p2 = {
					...p,
					ratings: {
						...p.ratings,
						// ovr.basketball subtracts OVR_RESCALE_OFFSET, so scale the legacy value
						ovr:
							(p.ratings.ovr - OVR_RESCALE_OFFSET) * injuryFactor +
							OVR_RESCALE_OFFSET,
					},
				};
				if (p.ratings.ovrs) {
					p2.ratings.ovrs = Object.fromEntries(
						Object.entries(p.ratings.ovrs).map(([key, ovr]) => [
							key,
							ovr * injuryFactor,
						]),
					);
				}
				players2.push(p2);
			}
		}
	} else {
		players2 = players;
	}

	return ovrBasketball.ovr(players2, options);
};

export default ovr;

export const getReplacementValues:
	| ((players: any[], numTeams: number) => any)
	| undefined = undefined;

export const prepareWholeRoster:
	| ((players: any[], replacementValues?: any) => any)
	| undefined = undefined;

type DepthPlayer = Player & { ratings: { [key: string]: unknown } };

// For roster composition, the players who count towards the part of team ovr from each of TEAM_OVR_RANK_KEYS (a position, or a rating in basketball), split into groups
export const getDepths = <P extends DepthPlayer>(
	players: P[],
	options: { playoffs: boolean },
): Record<string, KeyDepth<P>> => ovrBasketball.getDepths(players, options);
