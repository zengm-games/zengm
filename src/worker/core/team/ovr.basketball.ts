import { defaultGameAttributes } from "../../../common/defaultGameAttributes.ts";
import { g } from "../../util/index.ts";
import type { Depth } from "./ovr.ts";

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

// Players in the order they count towards team ovr, with the value used for each. Only the top players count, and the first numStarters of them are the starters.
export const getDepth = <P extends Player>(players: P[], rating?: string) => {
	const numPlayersOnCourt = getNumPlayersOnCourt();

	// With fewer players on the court, the first coefficients are used for them and the normal bench coefficients for the bench
	const numCounted = Math.min(numPlayersOnCourt, 5) + 5;
	const numStarters = Math.min(numPlayersOnCourt, numCounted);

	const depth = players
		.slice()
		// Sort first, so non-ovr ratings are based on the top ovr players
		.sort((a, b) => b.ratings.ovr - a.ratings.ovr)
		.map((p) => {
			if (rating === undefined) {
				return { p, value: p.ratings.ovr };
			}

			const val = p.ratings[rating];
			if (typeof val === "number") {
				return { p, value: val };
			}

			throw new Error(`Rating not found for "${rating}"`);
		})
		.slice(0, numCounted);

	return {
		numPlayersOnCourt,
		numStarters,
		players: depth,
	};
};

export const ovr = (
	players: Player[],
	{
		depth = "all",
		playoffs = false,
		rating,
	}: {
		// Unlike other sports, the normal team ovr counts bench players too, so the default is "all"
		depth?: Depth;
		playoffs?: boolean;
		rating?: string;
	},
) => {
	const {
		numPlayersOnCourt,
		numStarters,
		players: depthPlayers,
	} = getDepth(players, rating);

	// See analysis/team-ovr-basketball
	let a, b, k;
	if (playoffs) {
		a = 0.6388;
		b = -0.2245;
		k = 157.43;
	} else {
		a = 0.3334;
		b = -0.1609;
		k = 102.98;
	}

	// Coefficient index for each player in depthPlayers. With fewer than 5 players on the court, skip the coefficients of the normal starters who are now bench players.
	const coefficientIndexes = [];
	for (let i = 0; i < Math.min(numPlayersOnCourt, 5); i++) {
		coefficientIndexes.push(i);
	}
	for (let i = 5; i < 10; i++) {
		coefficientIndexes.push(i);
	}

	let predictedMOV = -k;
	for (const [i, coefficientIndex] of coefficientIndexes.entries()) {
		const isStarter = i < numStarters;
		if (
			(depth === "starters" && !isStarter) ||
			(depth === "bench" && isStarter)
		) {
			continue;
		}
		predictedMOV +=
			a * Math.exp(b * coefficientIndex) * (depthPlayers[i]?.value ?? 0);
	}

	if (numPlayersOnCourt < 5) {
		// Rough estimates to keep ovr on 0-100 scale
		predictedMOV += (60 * (5 - numPlayersOnCourt)) / 5;
	}

	if (rating !== undefined || depth !== "all") {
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
