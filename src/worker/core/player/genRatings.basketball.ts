import genFuzz from "./genFuzz.ts";
import heightToRating from "./heightToRating.ts";
import limitRating from "./limitRating.ts";
import genRatingLuck, {
	type RatingKeyNotHgt,
} from "./genRatingLuck.basketball.ts";
import type { PlayerRatings } from "../../../common/types.basketball.ts";
import { randInt, realGauss, truncGauss } from "../../../common/random.ts";

/**
 * Height of a draft prospect, in inches. With this, players in random players leagues are like the NBA in 2022-26, which has fewer very short and very tall players than before.
 *
 * A normal distribution has the right number of players from about 6'0" to 7'1", but almost nobody like Muggsy Bogues or Yao Ming. So some players are from a much wider one.
 */
const genHeight = () => {
	const AVERAGE = 78.4;
	const SPREAD = 2.65;
	const WIDE_SPREAD = 4.7;
	const WIDE_FRACTION = 0.1;

	// 5'3" and 7'9", because anything beyond that would look like a bug
	const MIN = 63;
	const MAX = 93;

	const spread = Math.random() < WIDE_FRACTION ? WIDE_SPREAD : SPREAD;
	return truncGauss(AVERAGE, spread, MIN, MAX);
};

// About 6'10"
const TALL = 60;

/**
 * For each rating of a 19 year old draft prospect:
 *
 * - average: Average for a player with a hgt rating of 50, which is between 6'7" and 6'8".
 * - hgt: How much the average changes for each point of hgt.
 * - tall: How much more the average changes for each point of hgt above TALL.
 * - spread: Standard deviation, for players of the same height.
 * - inside: Some players play more inside than others, regardless of height. This is what makes shooters who never go inside, big men who never shoot, and everything in between.
 */
const RATING_INFO: Record<
	RatingKeyNotHgt,
	{
		average: number;
		hgt: number;
		tall?: number;
		spread: number;
		inside: number;
	}
> = {
	stre: { average: 41, hgt: 0.22, spread: 6.4, inside: 0.3 },
	spd: { average: 49, hgt: -0.4, spread: 6.4, inside: 0 },
	jmp: { average: 48, hgt: -0.3, spread: 6.9, inside: 0 },
	endu: { average: 35, hgt: -0.1, spread: 6, inside: 0 },
	ins: { average: 35, hgt: 0.2, spread: 10.1, inside: 0.6 },
	dnk: { average: 46, hgt: 0.25, spread: 8.3, inside: 0.5 },
	ft: { average: 39, hgt: -0.4, spread: 7.8, inside: -0.3 },
	fg: { average: 36, hgt: -0.35, spread: 8.7, inside: -0.2 },
	tp: { average: 35.5, hgt: -0.45, spread: 10.1, inside: -0.7 },
	oiq: { average: 32, hgt: -0.1, spread: 8.7, inside: 0 },
	diq: { average: 35, hgt: 0.05, spread: 6.4, inside: 0 },
	drb: { average: 45, hgt: -0.42, spread: 5.5, inside: -0.2 },
	pss: { average: 42, hgt: -0.38, spread: 6, inside: -0.1 },

	// Without tall, players over 7'2" would get way too many rebounds, because hgt also counts directly for that. In the NBA, they don't get more than other big men.
	reb: { average: 45, hgt: 0.35, tall: -0.6, spread: 6.9, inside: 0.4 },
};

// How similar a player's ratings are to each other. See genRatingLuck. With a higher OVERALL_CORRELATION, more prospects are good or bad at everything, so it's easier to tell who will be a star, and there are fewer late bloomers.
const OVERALL_CORRELATION = 0.15;
const GROUP_CORRELATION = 0.45;

/**
 * How talented a prospect is overall. Like realGauss, the average is 0 and the standard deviation is 1, but there's a longer tail at the top. So most prospects are close to each other, and sometimes there's a special one who will probably be a star, like in real draft classes.
 */
const genTalent = () => {
	// Exponential distributions have an average and standard deviation of 1. With fewer of them, the tail is longer.
	const NUM_EXPONENTIALS = 4;

	let sum = 0;
	for (let i = 0; i < NUM_EXPONENTIALS; i++) {
		sum -= Math.log(1 - Math.random());
	}
	return (sum - NUM_EXPONENTIALS) / Math.sqrt(NUM_EXPONENTIALS);
};

const genRatings = (
	season: number,
	scoutingLevel: number,
	// For real players, who already have a height
	hgtOverride?: number,
): {
	heightInInches: number;
	ratings: PlayerRatings;
} => {
	let heightInInches = genHeight();

	const wingspanAdjust = heightInInches + randInt(-1, 1); // hgt 0-100 corresponds to height 5'6" to 7'9" (Anything taller or shorter than the extremes will just get 100/0)

	const hgt = hgtOverride ?? heightToRating(wingspanAdjust);
	heightInInches = Math.round(heightInInches);

	const luck = genRatingLuck(
		OVERALL_CORRELATION,
		GROUP_CORRELATION,
		genTalent(),
	);
	const insideLuck = realGauss();

	const getRating = (key: RatingKeyNotHgt) => {
		const info = RATING_INFO[key];

		// Scale down luck when it's partly replaced by insideLuck, so spread is still the standard deviation
		const totalLuck =
			info.inside * insideLuck + Math.sqrt(1 - info.inside ** 2) * luck[key];

		return limitRating(
			info.average +
				info.hgt * (hgt - 50) +
				(info.tall ?? 0) * Math.max(0, hgt - TALL) +
				info.spread * totalLuck,
		);
	};

	const ratings = {
		stre: getRating("stre"),
		spd: getRating("spd"),
		jmp: getRating("jmp"),
		endu: getRating("endu"),
		ins: getRating("ins"),
		dnk: getRating("dnk"),
		ft: getRating("ft"),
		fg: getRating("fg"),
		tp: getRating("tp"),
		oiq: getRating("oiq"),
		diq: getRating("diq"),
		drb: getRating("drb"),
		pss: getRating("pss"),
		reb: getRating("reb"),
		hgt,
		fuzz: genFuzz(scoutingLevel),
		ovr: 0,
		pos: "F",
		pot: 0,
		season,
		skills: [],
	};

	return {
		heightInInches,
		ratings,
	};
};

export default genRatings;
