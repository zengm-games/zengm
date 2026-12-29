import { COMPOSITE_WEIGHTS } from "../../../common/constants.basketball.ts";
import { helpers } from "../../util/index.ts";
import type { ShotSelectionType } from "./shotSelection.ts";

/**
 * Some skills are worth more than what they do for the player who has them. For example, 3 point shooters make it easier for their teammates to score inside, because someone has to guard them.
 *
 * These are the same skills that are displayed next to a player's name, except here they're not all or nothing. A player at the cutoff for a skill gets half credit.
 *
 * Passing works a little differently, see getPassingHelp in shotSelection.ts.
 */
const SKILLS = {
	"3": "shootingThreePointer",
	A: "athleticism",
	B: "dribbling",
	Di: "defenseInterior",
	Dp: "defensePerimeter",
	Po: "shootingLowPost",
	R: "rebounding",
} as const;

type Skill = keyof typeof SKILLS;

const skillKeys = helpers.keys(SKILLS);

export type SkillCredits = Record<Skill, number>;

// Before teams took a lot of 3s, someone still had to guard the good shooters from mid-range. That doesn't make as much space.
const MID_RANGE_CUTOFF = 0.59;
const MID_RANGE_SPACING = 0.35;

/**
 * @param threePointImportance From 0 (nobody shoots 3s) to 1 (default settings, or even more 3s).
 */
export const getSkillCredits = (
	compositeRating: Record<string, number>,
	threePointImportance: number,
): SkillCredits => {
	const credits = {} as SkillCredits;
	for (const skill of skillKeys) {
		const key = SKILLS[skill];
		credits[skill] = helpers.sigmoid(
			compositeRating[key]!,
			25,
			COMPOSITE_WEIGHTS[key]!.skill!.cutoff!,
		);
	}

	credits["3"] =
		threePointImportance * credits["3"] +
		(1 - threePointImportance) *
			MID_RANGE_SPACING *
			helpers.sigmoid(compositeRating.shootingMidRange!, 25, MID_RANGE_CUTOFF);

	return credits;
};

/**
 * Diminishing returns are different for each skill. These are how much the best player on the court matters, then the 2nd best, then the 3rd best, etc.
 *
 * One great rim protector is about all you need, but there is no such thing as too much shooting or perimeter defense. These are based on how NBA teams do with different numbers of players with each skill, except there is no good stat for perimeter defense, post scoring, or athleticism.
 */
export const RANK_WEIGHTS = {
	"3": [1, 1, 1, 1, 1],
	A: [1, 1, 1, 1, 1],
	Dp: [1, 1, 1, 1, 1],
	R: [1, 1, 1, 1, 1],

	// In between
	B: [1, 0.6, 0.4, 0.25, 0.1],
	Ps: [1, 0.6, 0.4, 0.25, 0.1],

	Di: [1, 0.3, 0.1, 0, 0],
	Po: [1, 0.3, 0.1, 0, 0],
};

/**
 * Add up values, multiplying the highest one by the first weight, the 2nd highest by the 2nd weight, etc. With more players than weights, the last weight is used for all of the extra players.
 *
 * @param sorted Values for each player on the court, sorted from highest to lowest.
 * @param exclude Ignore one player with this value, to count only his teammates.
 */
export const getRankedSum = (
	sorted: number[],
	weights: number[],
	exclude?: number,
) => {
	let sum = 0;
	let rank = 0;
	let excluded = exclude === undefined;
	for (let i = 0; i < sorted.length; i++) {
		const value = sorted[i]!;
		if (!excluded && value === exclude) {
			excluded = true;
			continue;
		}
		sum += value * (rank < weights.length ? weights[rank]! : weights.at(-1)!);
		rank += 1;
	}
	return sum;
};

/**
 * Same as getRankedSum, but this is a weighted average. So it's on the same scale as the values, no matter how many players are on the court.
 */
export const getRankedAverage = (
	sorted: number[],
	weights: number[],
	exclude?: number,
) => {
	const numPlayers = sorted.length - (exclude === undefined ? 0 : 1);
	let sumWeights = 0;
	for (let i = 0; i < numPlayers; i++) {
		sumWeights += i < weights.length ? weights[i]! : weights.at(-1)!;
	}
	return getRankedSum(sorted, weights, exclude) / sumWeights;
};

// This gets called several times every possession with just 5 values, and for that an insertion sort is much faster than the built-in sort. Sorts in place.
export const sortDescending = (values: number[]) => {
	for (let i = 1; i < values.length; i++) {
		const value = values[i]!;
		let j = i - 1;
		while (j >= 0 && values[j]! < value) {
			values[j + 1] = values[j]!;
			j -= 1;
		}
		values[j + 1] = value;
	}
	return values;
};

export type Synergy = {
	// These are added to the composite ratings of the team
	defInterior: number;
	defPerimeter: number;
	dribbling: number;
	rebounding: number;

	// [points per shot] For each player, how much do his teammates help him with each type of shot?
	shots: Record<ShotSelectionType, number>[];
};

/**
 * @param players Skills of each player on the court for one team.
 */
export const getSynergy = (players: SkillCredits[]): Synergy => {
	const sorted = {} as Record<Skill, number[]>;
	for (const skill of skillKeys) {
		sorted[skill] = sortDescending(players.map((player) => player[skill]));
	}

	const team = (skill: Skill) =>
		getRankedSum(sorted[skill], RANK_WEIGHTS[skill]);

	const defAthleticism = 0.015 * team("A");

	return {
		defInterior: 0.05 * team("Di") + defAthleticism,
		defPerimeter: 0.035 * team("Dp") + defAthleticism,
		dribbling: 0.03 * team("B"),
		rebounding: 0.015 * team("R"),

		shots: players.map((player) => {
			// Only count teammates, because what a player's own skills do for himself is already in his ratings
			const teammates = (skill: Skill) =>
				getRankedSum(sorted[skill], RANK_WEIGHTS[skill], player[skill]);

			const spacing = 0.04 * teammates("3");
			const postThreat = 0.07 * teammates("Po");
			const penetration = 0.045 * teammates("B");

			// Fast breaks
			const athleticism = 0.03 * team("A");

			return {
				// With good shooters around him, there's more room inside
				atRim: spacing + penetration + athleticism,
				lowPost: spacing + 0.5 * penetration,
				midRange: 0.5 * spacing + 0.5 * postThreat + 0.5 * penetration,
				// If someone is double teamed or beats his man, someone else is open
				threePointer: postThreat + penetration,
			};
		}),
	};
};
