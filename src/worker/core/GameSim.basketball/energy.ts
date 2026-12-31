import { helpers } from "../../util/index.ts";

/**
 * How tired are players? Energy is 1 for a rested player and 0 for someone with nothing left.
 *
 * It does two separate things:
 *
 * - It determines when a player gets some rest (getRestFactor). That's a big effect, because coaches don't wait until someone is exhausted.
 * - It makes him play a bit worse (getPlayFactor). That's a small effect. When an NBA player gets more minutes than in the previous season, his stats per minute stay about the same.
 */

// Per minute on the court, for a player with 0 endurance. This is what determines how much starters play, so it's fit to minutes per game of current NBA stars.
const ENERGY_LOST = 0.05;

// Starters play more in the playoffs. For NBA stars it's about 3 more minutes per game.
const ENERGY_LOST_PLAYOFFS = 0.03;

// Per minute on the bench
const ENERGY_GAINED = 0.094;

// Players with less energy than this get a rest even if that makes the lineup unbalanced
const EXHAUSTED = 0.71;

// How much worse is a player with 0 energy than when he's rested? Stars usually have between 0.8 and 0.9, so for them it's just 1% or 2%. If this was 0, then the best strategy would be to never rest them. If it's 0.2, then giving a star more minutes than normal already makes his team worse.
const TIRED_EFFECT = 0.12;

// How much does a coach want to rest a tired player? This gets multiplied by the square of how tired he is, so being a little tired hardly matters, and being very tired matters a lot. That's why stars play a similar number of minutes, even if some of them are much better than others. It's fit to the minutes of everybody from the NBA's leaders to bench players.
const REST_EFFECT = 7;

export const updateEnergy = (
	energy: number,
	{
		endurance,
		fatigueFactor,
		minutes,
		onCourt,
		playoffs,
	}: {
		// Endurance composite rating
		endurance: number;

		// From the league settings. Starters played more in the past, so this is lower for old seasons.
		fatigueFactor: number;

		minutes: number;
		onCourt: boolean;
		playoffs: boolean;
	},
) => {
	const change = onCourt
		? -fatigueFactor *
			(playoffs ? ENERGY_LOST_PLAYOFFS : ENERGY_LOST) *
			(1 - endurance)
		: ENERGY_GAINED;
	return helpers.bound(energy + minutes * change, 0, 1);
};

/**
 * How well does a player play when he has this much energy? This is the same for everything he does. Multiply it by his ratings when they determine how good he is at something, and by the relative probability of him being the one who does something, such as shooting or getting a rebound.
 */
export const getPlayFactor = (energy: number) =>
	1 - TIRED_EFFECT * (1 - energy);

/**
 * How much does a coach want to have a player on the court when he has this much energy? Multiply it by how good he is.
 *
 * @param urgency 0 normally. Higher means that winning right now matters more than rest, like at the end of a game.
 */
export const getRestFactor = (energy: number, urgency: number) =>
	(Math.exp(-REST_EFFECT * (1 - energy) ** 2) + urgency) / (1 + urgency);

export const isExhausted = (energy: number) => energy < EXHAUSTED;
