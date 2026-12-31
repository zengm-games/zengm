import { OVR_RESCALE_OFFSET } from "../../../common/constants.ts";
import { defaultGameAttributes } from "../../../common/defaultGameAttributes.ts";
import { g } from "../../util/index.ts";
import { RATINGS } from "../../../common/constants.ts";
import { getDepthGroups, type KeyDepth } from "./depthGroups.ts";

type Player = {
	ratings: {
		ovr: number;
		pos: string;
		[key: string]: unknown;
	};
};

const getNumPlayersOnCourt = () =>
	Object.hasOwn(g, "numPlayersOnCourt")
		? g.get("numPlayersOnCourt")
		: defaultGameAttributes.numPlayersOnCourt;

// See analysis/team-ovr-basketball
const getCoefficients = (playoffs: boolean) => {
	if (playoffs) {
		return { a: 0.6388, b: -0.2245, k: 157.43 };
	}
	return { a: 0.3334, b: -0.1609, k: 102.98 };
};

// Players who count towards team ovr, best first. With fewer players on the court, the first coefficients are used for them and the normal bench coefficients for the bench.
const getCounted = <P extends Player>(players: P[]) => {
	const numPlayersOnCourt = getNumPlayersOnCourt();
	const numCounted = Math.min(numPlayersOnCourt, 5) + 5;

	return {
		numPlayersOnCourt,
		numStarters: Math.min(numPlayersOnCourt, numCounted),
		// Sorted by ovr, so non-ovr ratings are based on the top ovr players
		players: players
			.slice()
			.sort((a, b) => b.ratings.ovr - a.ratings.ovr)
			.slice(0, numCounted),
	};
};

// The weight of the player at index i of the counted players. With fewer than 5 players on the court, skip the coefficients of the normal starters who are now bench players.
const getWeight = (
	i: number,
	numPlayersOnCourt: number,
	{ a, b }: { a: number; b: number },
) => {
	const numCourtCoefficients = Math.min(numPlayersOnCourt, 5);
	const coefficientIndex =
		i < numCourtCoefficients ? i : i - numCourtCoefficients + 5;
	return a * Math.exp(b * coefficientIndex);
};

const getValue = (p: Player, rating: string | undefined) => {
	if (rating === undefined) {
		// The MOV model is calibrated on the legacy (pre-rescale) ovr scale
		return p.ratings.ovr - OVR_RESCALE_OFFSET;
	}

	const val = p.ratings[rating];
	if (typeof val === "number") {
		return val;
	}

	throw new Error(`Rating not found for "${rating}"`);
};

// For roster composition, the players who count towards team ovr for each rating, split into starters and bench
export const getDepths = <P extends Player>(
	players: P[],
	{ playoffs }: { playoffs: boolean },
) => {
	const counted = getCounted(players);
	const coefficients = getCoefficients(playoffs);
	const groups = getDepthGroups(
		[{ type: "starters", numPlayers: counted.numStarters }],
		counted.players.length,
	);

	const depths: Record<string, KeyDepth<P>> = {};
	for (const rating of RATINGS) {
		depths[rating] = {
			groups,
			players: counted.players.map((p, i) => ({
				p,
				value: getValue(p, rating),
				weight: getWeight(i, counted.numPlayersOnCourt, coefficients),
			})),
		};
	}
	return depths;
};

// Unlike other sports, the normal team ovr counts bench players too
export const ovr = (
	players: Player[],
	{
		playoffs = false,
		rating,
	}: {
		playoffs?: boolean;
		rating?: string;
	},
) => {
	const counted = getCounted(players);
	const coefficients = getCoefficients(playoffs);

	let predictedMOV = -coefficients.k;
	for (let i = 0; i < Math.min(counted.numPlayersOnCourt, 5) + 5; i++) {
		const p = counted.players[i];
		predictedMOV +=
			getWeight(i, counted.numPlayersOnCourt, coefficients) *
			(p ? getValue(p, rating) : 0);
	}

	if (counted.numPlayersOnCourt < 5) {
		// Rough estimates to keep ovr on 0-100 scale
		predictedMOV += (60 * (5 - counted.numPlayersOnCourt)) / 5;
	}

	if (rating !== undefined) {
		// In this case, we're ultimately using the value to compute a rank or some other relative score, so we don't care about the scale
		return predictedMOV;
	}

	// Translate from -15/15 to 0/100 scale
	let rawOVR = (predictedMOV * 50) / 15 + 50;

	if (playoffs) {
		rawOVR -= 40;
	}

	return Math.round(rawOVR);
};
