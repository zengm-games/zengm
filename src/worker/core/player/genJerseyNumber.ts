import { idb } from "../../db/index.ts";
import { g, helpers } from "../../util/index.ts";
import { last, range } from "../../../common/utils.ts";
import type {
	JerseyNumbers,
	JerseyNumberWeights,
	NonEmptyArray,
} from "../../../common/types.ts";
import { choice } from "../../../common/random.ts";
import { defaultJerseyNumbers } from "./defaultJerseyNumbers.ts";

const getJerseyNumbers = () => {
	return g.get("jerseyNumbers") ?? defaultJerseyNumbers;
};

const getPositionWeights = (
	jerseyNumbers: JerseyNumbers,
	pos: string,
): JerseyNumberWeights => {
	return jerseyNumbers.positions?.[pos] ?? jerseyNumbers.default;
};

export const isJerseyNumberAllowedForPos = (
	jerseyNumber: string,
	pos: string,
) => {
	return Object.hasOwn(
		getPositionWeights(getJerseyNumbers(), pos),
		jerseyNumber,
	);
};

export const getTeammateJerseyNumbers = async (
	tid: number,
	pidsIgnore: number[],
) => {
	const pidsIgnoreSet = new Set(pidsIgnore);
	const jerseyNumbers = [];

	if (tid >= 0) {
		const teammates = (
			await idb.cache.players.indexGetAll("playersByTid", tid)
		).filter((p) => !pidsIgnoreSet.has(p.pid));
		for (const p of teammates) {
			const teamJerseyNumber = p.jerseyNumber;
			if (teamJerseyNumber) {
				jerseyNumbers.push(teamJerseyNumber);
			}
		}
	}

	return jerseyNumbers;
};

// Retired numbers belonging to pidsAllowed are not included, so they can still be worn
const getRetiredJerseyNumbers = async (
	tid: number,
	pidsAllowed: number[] = [],
) => {
	if (tid < 0) {
		return [];
	}

	const t = await idb.cache.teams.get(tid);
	return (t?.retiredJerseyNumbers ?? [])
		.filter((row) => row.pid === undefined || !pidsAllowed.includes(row.pid))
		.map((row) => row.number);
};

// Numbers worn by teammates (other than pidsIgnore) or retired by the team (except for pidsRetiredAllowed)
export const getUnavailableJerseyNumbers = async (
	tid: number,
	pidsIgnore: number[],
	pidsRetiredAllowed: number[] = [],
) => {
	return new Set([
		...(await getTeammateJerseyNumbers(tid, pidsIgnore)),
		...(await getRetiredJerseyNumbers(tid, pidsRetiredAllowed)),
	]);
};

// When every number in the settings is taken, pick from 100-199, then 200-299, etc.
const genOverflowJerseyNumber = (taken: Set<string>) => {
	for (let prefix = 1; ; prefix++) {
		const candidates = range(prefix * 100, (prefix + 1) * 100)
			.map(String)
			.filter((jerseyNumber) => !taken.has(jerseyNumber));
		if (candidates.length > 0) {
			return choice(candidates);
		}
	}
};

const genJerseyNumber = async (
	p: {
		pid?: number;
		tid: number;
		jerseyNumber?: string;
		ratings: NonEmptyArray<{
			pos: string;
		}>;
		stats: {
			jerseyNumber?: string;
		}[];
	},

	// When this is undefined, it'll read from the database to find what it should be. But that won't work during league creation. Also sometimes "teamJerseyNumbersInput" needs to be overwritten, like when processing trades
	teamJerseyNumbersInput?: string[],
	retiredJerseyNumbersInput?: string[],
): Promise<string> => {
	const prevJerseyNumber = helpers.getJerseyNumber(p);
	if (p.tid < 0 && prevJerseyNumber !== undefined) {
		return prevJerseyNumber;
	}

	const teamJerseyNumbers =
		teamJerseyNumbersInput ??
		(await getTeammateJerseyNumbers(p.tid, p.pid !== undefined ? [p.pid] : []));
	const retiredJerseyNumbers =
		retiredJerseyNumbersInput ?? (await getRetiredJerseyNumbers(p.tid));
	const taken = new Set([...teamJerseyNumbers, ...retiredJerseyNumbers]);
	const isAvailable = (jerseyNumber: string) => !taken.has(jerseyNumber);

	if (prevJerseyNumber && isAvailable(prevJerseyNumber)) {
		// Keep old jersey number if it is available, even if it's not in the settings or not allowed for the player's position
		return prevJerseyNumber;
	}

	const source = getJerseyNumbers();

	// Position ranges are strict, and within them some numbers are more common than others
	const positionWeights = getPositionWeights(source, last(p.ratings).pos);
	const positionCandidates = Object.keys(positionWeights).filter(isAvailable);
	if (positionCandidates.length > 0) {
		return choice(
			positionCandidates,
			(jerseyNumber) => positionWeights[jerseyNumber]!,
		);
	}

	// No position number available, so fall back to any default number, ignoring frequencies since this is already an unusual situation
	const defaultCandidates = Object.keys(source.default).filter(isAvailable);
	if (defaultCandidates.length > 0) {
		return choice(defaultCandidates);
	}

	return genOverflowJerseyNumber(taken);
};

export default genJerseyNumber;
