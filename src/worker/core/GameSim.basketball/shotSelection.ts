import { helpers } from "../../util/index.ts";
import { getRankedAverage, RANK_WEIGHTS } from "./synergy.ts";

/**
 * Who shoots, and what type of shot do they take?
 *
 * For every shot, all the players on the court are considered for each of the 4 types of shots. Each of those options has some value (basically points per shot, from the player's ratings) plus random noise, and the offense takes the best option. If the noise has a Gumbel distribution, then that is the same as picking an option with probability proportional to exp(value / NOISE), so it takes just one random number and no actual noise needs to be generated.
 *
 * Some of the noise is how open the player is. If a great option gets picked, that says nothing about how open he was. If a bad option gets picked, he must have been open, or it would not have been picked. So the more often an option is picked, the less open it is on average. That is what makes efficiency go down when a player shoots more. See getOpenness.
 */

export type ShotSelectionType =
	| "atRim"
	| "lowPost"
	| "midRange"
	| "threePointer";

export const SHOT_SELECTION_TYPES: ShotSelectionType[] = [
	"atRim",
	"lowPost",
	"midRange",
	"threePointer",
];

// [points] How much luck is there in which shot is available on a possession? Higher values mean shots are spread out more evenly between players and types of shots.
export const SHOT_NOISE = 0.5;

// How much of SHOT_NOISE is being open (which makes it easier to score), as opposed to things that don't matter for making the shot? This is what makes players less efficient when they take more shots, or when they take more of the same type of shot.
//
// The player one is fit to what happens to NBA players when their teammates change, and they have to shoot more or less than the previous season. If it's too high, then stars with high usage are too inefficient, and don't matter enough.
const PLAYER_OPENNESS_FRACTION = 0.3;
const TYPE_OPENNESS_FRACTION = 0.45;

// Beyond this, players who rarely shoot do not get any more open
const PLAYER_OPENNESS_MAX = 1;

// [points] A mid-range shot is what's left when nothing better is available. Players who are good at it don't have to force their other shots, so those become easier. This gets multiplied by the fraction of a player's shots that are mid-range, relative to average. In real life, this is about 0.2 for shots at the rim, from 3-10 feet, and from three, when comparing players with similar ratings.
const MID_RANGE_FALLBACK = 0.2;
const MID_RANGE_AVERAGE_FRACTION = 0.16;

// [points] How much does playing with a good passer help?
const PASSING_HELP = 0.35;

// Go to scorers more than expected just from the value of their shots. This gets multiplied by the log of the usage composite rating.
const USAGE_FACTOR = 0.48;

// How much do players stick to the types of shots they're good at? Higher means more specialists, such as shooters who only take 3s.
const SPECIALIZATION = 1.5;

// How much does shotSelection (oiq) affect which types of shots a player takes? High shotSelection sticks to the shots he's good at.
const SHOT_SELECTION_TYPE = 1.5;

// How much more do good scorers shoot than bad scorers? This is from the value of their shots, so 3 point shooting only matters in leagues where teams take a lot of 3s.
const SCORER_VOLUME = 0.9;

// How much does shotSelection (oiq) affect how much a player shoots? With high shotSelection, good scorers shoot more and bad scorers shoot less. With low shotSelection, there is less difference between them.
const SHOT_SELECTION_VOLUME = 1.1;

// [points] Total value of the shots of an average starter. Players above this are good scorers and players below this are bad scorers.
const AVERAGE_TOTAL_VALUE = 1.95;

// Good ball handlers can beat their man off the dribble, so they get closer to the basket. Everybody else still gets inside without the ball, so there's no penalty for bad ball handlers. This is how many points per shot more they like those shots than expected from their value, for each point of dribbling above average.
const DRIBBLING_INSIDE = 2;
const AVERAGE_DRIBBLING = 0.55;

// Good mid-range shooters like that shot more than expected from its value
const MID_RANGE_PREFERENCE = 1;

// Below this, players are reluctant to shoot 3s at all
const THREE_POINTER_RELUCTANT_CUTOFF = 0.42;

type ShotTypeInfo = {
	pts: number;

	// Probability of making the shot is probMake + probMakeSkill * composite rating, before accounting for defense
	probMake: number;
	probMakeSkill: number;

	probAndOne: number;
	probMissAndFoul: number;

	// [points] How easy is it to get this type of shot?
	availability: number;

	// [points] Value of this type of shot for an average starter, not including availability
	averageValue: number;

	// Is this close to the basket? See DRIBBLING_INSIDE.
	inside: boolean;

	// Affects the probability of a made shot being assisted
	assisted: number;

	// How much does defense lower the probability of making the shot? This gets multiplied by a mix of the defenseInterior and defensePerimeter composite ratings of the team, which is defenseAverage for an average team.
	defense: number;
	defenseInteriorFraction: number;
	defenseAverage: number;

	// Probability of getting blocked is this times the blocking composite rating squared
	block: number;
};

export const SHOT_TYPE_INFO: Record<ShotSelectionType, ShotTypeInfo> = {
	atRim: {
		pts: 2,
		probMake: 0.379,
		probMakeSkill: 1.1,
		probAndOne: 0.25,
		probMissAndFoul: 0.37,
		availability: -0.87,
		averageValue: 1.64,
		inside: true,
		assisted: 0.65,
		defense: 0.43,
		defenseInteriorFraction: 0.9,
		defenseAverage: 0.602,
		block: 0.312,
	},
	lowPost: {
		pts: 2,
		probMake: 0.389,
		probMakeSkill: 0.68,
		probAndOne: 0.15,
		probMissAndFoul: 0.33,
		availability: -0.34,
		averageValue: 1.13,
		inside: true,
		assisted: -0.1,
		defense: 0.52,
		defenseInteriorFraction: 0.75,
		defenseAverage: 0.595,
		block: 0.291,
	},
	midRange: {
		pts: 2,
		probMake: 0.234,
		probMakeSkill: 0.65,
		probAndOne: 0.05,
		probMissAndFoul: 0.07,
		availability: -0.18,
		averageValue: 0.93,
		inside: false,
		assisted: 0.2,
		defense: 0.3,
		defenseInteriorFraction: 0.25,
		defenseAverage: 0.575,
		block: 0.098,
	},
	threePointer: {
		pts: 3,
		probMake: 0.283,
		probMakeSkill: 0.39,
		probAndOne: 0.01,
		probMissAndFoul: 0.02,
		availability: -0.02,
		averageValue: 1.05,
		inside: false,
		assisted: 1.95,
		defense: 0.15,
		defenseInteriorFraction: 0,
		defenseAverage: 0.564,
		block: 0.0296,
	},
};

// With default settings, about this many shots are 3 pointers, and this many of the 2 pointers are mid-range
const THREE_POINTER_FRACTION = 0.39;
const MID_RANGE_FRACTION = 0.245;

// All other shots are close to the basket
const INSIDE_FRACTION = (1 - THREE_POINTER_FRACTION) * (1 - MID_RANGE_FRACTION);

// Teams can't take all their shots from one place
const MAX_FRACTION = 0.98;

// Not 0, because even teams who never shoot 3s will throw one up at the end of a quarter, and then someone has to be picked to do that
const MIN_TYPE_FACTOR = 1e-6;

/**
 * How do league settings change how often teams take each of SHOT_SELECTION_TYPES? Default settings are 1 for all of them.
 *
 * For an average team, the number of 3 pointers and the number of mid-range shots really are multiplied by the tendency factors. It's not that simple for every team, because a team with a lot of shooters can't take more than 100% of its shots from there. These factors only change how often each type of shot is available, compared to the other types.
 */
export const getTypeFactors = ({
	midRangeTendencyFactor,
	threePointers,
	threePointTendencyFactor,
}: {
	midRangeTendencyFactor: number;
	threePointers: boolean;
	threePointTendencyFactor: number;
}) => {
	// With no 3 point line, there is no reason to shoot from there
	const threePointer = helpers.bound(
		threePointers ? THREE_POINTER_FRACTION * threePointTendencyFactor : 0,
		0,
		MAX_FRACTION,
	);
	const twoPointer = 1 - threePointer;

	// When teams take fewer 3s, they take more mid-range shots instead. In the NBA, shots close to the basket have been 43-47% of all shots in every season since 1998, while 3s went from 16% to 42%. More 3s than normal have to come from all 2 pointers, because there aren't enough mid-range shots left to replace.
	const normalMidRangeFraction = Math.max(
		MID_RANGE_FRACTION,
		1 - INSIDE_FRACTION / twoPointer,
	);

	// More mid-range shots means less of the other 2 pointers, but the same number of 3 pointers
	const midRangeFraction = helpers.bound(
		normalMidRangeFraction * midRangeTendencyFactor,
		0,
		MAX_FRACTION,
	);

	const inside = (twoPointer * (1 - midRangeFraction)) / INSIDE_FRACTION;

	const factors: Record<ShotSelectionType, number> = {
		atRim: inside,
		lowPost: inside,
		midRange:
			(twoPointer * midRangeFraction) /
			((1 - THREE_POINTER_FRACTION) * MID_RANGE_FRACTION),
		threePointer: threePointer / THREE_POINTER_FRACTION,
	};

	return SHOT_SELECTION_TYPES.map((type) =>
		Math.max(factors[type], MIN_TYPE_FACTOR),
	);
};

type CompositeRatings = Record<string, number>;

export const getProbMakeNoDefense = (
	compositeRating: CompositeRatings,
	type: ShotSelectionType,
) => {
	const info = SHOT_TYPE_INFO[type];

	if (type === "threePointer") {
		let rating = compositeRating.shootingThreePointer!;
		let penalty = 0;
		if (rating > 0.55) {
			// Diminishing returns, scale 0.55-1.0 to 0.55-0.85
			rating = 0.55 + (rating - 0.55) * (0.3 / 0.45);
		} else if (rating < THREE_POINTER_RELUCTANT_CUTOFF) {
			penalty = 0.35 * (THREE_POINTER_RELUCTANT_CUTOFF - rating);
		}

		return info.probMake + info.probMakeSkill * rating - penalty;
	}

	const rating =
		type === "atRim"
			? compositeRating.shootingAtRim!
			: type === "lowPost"
				? compositeRating.shootingLowPost!
				: compositeRating.shootingMidRange!;

	return info.probMake + info.probMakeSkill * rating;
};

export const getProbFt = (compositeRating: CompositeRatings) =>
	Math.min(0.95, compositeRating.shootingFT! * 0.6 + 0.45);

// Raising it to a power makes the best players at drawing fouls stand out, like in the NBA. A lot of the efficiency of high scorers comes from free throws.
const FOUL_FACTOR = 0.67;
const FOUL_POWER = 2.8;

export const getShootingFoulFactor = (compositeRating: CompositeRatings) =>
	FOUL_FACTOR * (compositeRating.drawingFouls! / 0.5) ** FOUL_POWER;

/**
 * Relative weights for each of SHOT_SELECTION_TYPES. This only depends on the player and the league settings, not on his teammates or the defense.
 *
 * @param typeFactors From getTypeFactors. These are like changing availability in SHOT_TYPE_INFO. So when nobody shoots 3s, a player who can't do anything else shoots less, but a player who's also good inside just takes more shots there.
 */
export const getShotWeights = (
	compositeRating: CompositeRatings,
	typeFactors: number[],
) => {
	const probFt = getProbFt(compositeRating);
	const foulFactor = getShootingFoulFactor(compositeRating);
	const skillValues = SHOT_SELECTION_TYPES.map((type) => {
		const { defense, defenseAverage, probAndOne, probMissAndFoul, pts } =
			SHOT_TYPE_INFO[type];

		const probMake = helpers.bound(
			getProbMakeNoDefense(compositeRating, type) - defense * defenseAverage,
			0.02,
			0.97,
		);

		let value =
			probMake * (pts + probAndOne * foulFactor * probFt) +
			(1 - probMake) * probMissAndFoul * foulFactor * pts * probFt;

		if (type === "threePointer") {
			value -=
				7 *
				Math.max(
					0,
					THREE_POINTER_RELUCTANT_CUTOFF -
						compositeRating.shootingThreePointer!,
				);
		}

		return value;
	});

	const shotSelection = compositeRating.shotSelection! - 0.5;
	const typeFactor = SPECIALIZATION + SHOT_SELECTION_TYPE * shotSelection;
	const volumeFactor = SCORER_VOLUME + SHOT_SELECTION_VOLUME * shotSelection;

	const insidePreference =
		DRIBBLING_INSIDE *
		Math.max(0, compositeRating.dribbling! - AVERAGE_DRIBBLING);
	const midRangePreference =
		MID_RANGE_PREFERENCE * (compositeRating.shootingMidRange! - 0.5);

	// This determines which types of shots the player takes. The preferences are only used here, so they don't affect how much he shoots.
	const typeWeights = skillValues.map((value, i) => {
		const type = SHOT_SELECTION_TYPES[i]!;
		const { availability, averageValue, inside } = SHOT_TYPE_INFO[type];
		const preference =
			value +
			(inside
				? insidePreference
				: type === "midRange"
					? midRangePreference
					: 0);
		return (
			typeFactors[i]! *
			Math.exp(
				(availability +
					averageValue +
					typeFactor * (preference - averageValue)) /
					SHOT_NOISE,
			)
		);
	});

	// This determines how much the player shoots. Having several good types of shots is better than having just one.
	const totalValue =
		SHOT_NOISE *
		Math.log(
			helpers.sum(
				skillValues.map(
					(value, i) =>
						typeFactors[i]! *
						Math.exp(
							(value + SHOT_TYPE_INFO[SHOT_SELECTION_TYPES[i]!].availability) /
								SHOT_NOISE,
						),
				),
			),
		);
	const appeal =
		AVERAGE_TOTAL_VALUE +
		volumeFactor * (totalValue - AVERAGE_TOTAL_VALUE) +
		USAGE_FACTOR * Math.log(Math.max(compositeRating.usage!, 0.001));

	const factor = Math.exp(appeal / SHOT_NOISE) / helpers.sum(typeWeights);
	return typeWeights.map((typeWeight) => typeWeight * factor);
};

/**
 * How much does this team's defense lower the probability of making each type of shot, and how much less often does the offense take them?
 */
export const getShotDefense = (
	defenseInterior: number,
	defensePerimeter: number,
) =>
	SHOT_SELECTION_TYPES.map((type) => {
		const { defense, defenseAverage, defenseInteriorFraction, pts } =
			SHOT_TYPE_INFO[type];

		const rating =
			defenseInteriorFraction * defenseInterior +
			(1 - defenseInteriorFraction) * defensePerimeter;

		return {
			probMake: defense * rating,
			weight: Math.exp(
				(-defense * (rating - defenseAverage) * pts) / SHOT_NOISE,
			),
		};
	});

/**
 * How much do teammates help a player get good shots? The best passer matters the most, but it still helps to have more than one. Returns points per shot, and 0 is about average.
 *
 * @param sortedPassing Passing composite rating of each player on the court, sorted from highest to lowest.
 * @param passing Passing composite rating of the player taking the shot. He can't pass to himself.
 */
export const getPassingHelp = (sortedPassing: number[], passing: number) => {
	// In 1 on 1, nobody can pass to him, but there are no help defenders either
	if (sortedPassing.length === 1) {
		return 0;
	}

	return (
		PASSING_HELP *
		(getRankedAverage(sortedPassing, RANK_WEIGHTS.Ps, passing) - 0.55)
	);
};

// Good passers get most of the assists, and so do players who shoot a lot, because they have the ball a lot
const ASSIST_PASSING_POWER = 4;
const ASSIST_SHOOTING_POWER = 1;

/**
 * Relative probability of getting the assist when a teammate scores.
 *
 * @param passing Passing composite rating.
 * @param playerWeight Sum of all shot weights for this player.
 */
export const getPasserWeight = (passing: number, playerWeight: number) =>
	// In case everybody has a passing rating of 0
	Number.EPSILON +
	passing ** ASSIST_PASSING_POWER * playerWeight ** ASSIST_SHOOTING_POWER;

/**
 * How open is the player taking this shot, in points per shot? 0 is about average.
 */
export const getOpenness = ({
	midRangeFraction,
	numPlayersOnCourt,
	playerFraction,
	type,
	typeFraction,
}: {
	// What fraction of this player's shots are mid-range?
	midRangeFraction: number;
	numPlayersOnCourt: number;
	// What fraction of his team's shots does this player take, when he's on the court?
	playerFraction: number;
	type: ShotSelectionType;
	// What fraction of this player's shots are this type?
	typeFraction: number;
}) => {
	// The more a player shoots, the less open he is
	const playerOpenness = Math.min(
		-Math.log(playerFraction * numPlayersOnCourt),
		PLAYER_OPENNESS_MAX,
	);

	// Same for each type of shot, with two exceptions. There's no bonus for types of shots a player rarely takes, otherwise bad shooters would make too many of their rare 3 pointers. And there's no penalty for taking a lot of mid-range shots, because players who are good at those can get them any time.
	const typeOpenness =
		type === "midRange"
			? 0
			: Math.min(-Math.log(typeFraction * SHOT_SELECTION_TYPES.length), 0);

	const midRangeFallback =
		type === "midRange"
			? 0
			: MID_RANGE_FALLBACK * (midRangeFraction - MID_RANGE_AVERAGE_FRACTION);

	return (
		SHOT_NOISE *
			(PLAYER_OPENNESS_FRACTION * playerOpenness +
				TYPE_OPENNESS_FRACTION * typeOpenness) +
		midRangeFallback
	);
};

/**
 * Convert something in units of points per shot to a change in the probability of making a shot.
 */
export const ptsToProbMake = (
	pts: number,
	compositeRating: CompositeRatings,
	type: ShotSelectionType,
) => {
	const info = SHOT_TYPE_INFO[type];
	const probFt = getProbFt(compositeRating);
	const foulFactor = getShootingFoulFactor(compositeRating);

	return (
		pts /
		(info.pts +
			info.probAndOne * foulFactor * probFt -
			info.probMissAndFoul * foulFactor * info.pts * probFt)
	);
};

/**
 * Probability that this shot is assisted, if it goes in. Players who create their own shots are assisted less.
 */
export const getProbAssisted = (
	compositeRating: CompositeRatings,
	type: ShotSelectionType,
	passingHelp: number,
) => {
	// Usage was raised to the 1.9 power in loadTeams
	const selfCreation =
		0.6 * compositeRating.dribbling! +
		0.4 * compositeRating.usage! ** (1 / 1.9);

	const logit =
		SHOT_TYPE_INFO[type].assisted +
		(3 * passingHelp) / PASSING_HELP -
		11 * (selfCreation - 0.55);

	return 1 / (1 + Math.exp(-logit));
};
