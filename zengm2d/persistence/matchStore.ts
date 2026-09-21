/**
 * Persistance et journalisation des matchs simules (spec section 13).
 * Schema : `zengm2d.matchrecord.v1`.
 *
 * Le module est pur : il ne connait ni le navigateur ni Node. Les adaptateurs
 * de stockage (fichier, localStorage, IndexedDB) sont injectes.
 */
import { UnreplayableMatchError } from "../engine/src/errors.ts";
import { MatchSimulation, ENGINE_VERSION } from "../engine/src/simulation.ts";
import type { MatchResult, MatchOptions, TrajectoryFrame } from "../engine/src/types.ts";
import type { MatchEvent } from "../engine/src/events.ts";

export const MATCH_RECORD_SCHEMA = "zengm2d.matchrecord.v1";

export type MatchRecordTeams = {
	home: { tid: number; abbrev: string; pts: number };
	away: { tid: number; abbrev: string; pts: number };
};

export type MatchRecord = {
	schema: typeof MATCH_RECORD_SCHEMA;
	matchId: string;
	createdAt: string;
	seed: string;
	engineVersion: string;
	modelVersion: string;
	policyId: string;
	policyVersion: string;
	policyFallbacks: number;
	simHash: string;
	league: { lid?: number; season?: number; gid?: number; day?: number; phase?: number };
	teams: MatchRecordTeams;
	trajectoryRef: string | null;
	overtimes: number;
	scoreByPeriod: Array<[number, number]>;
	boxScore: MatchResult["boxScore"];
	advancedStats: MatchResult["advancedStats"];
	events: MatchEvent[];
	injuries: MatchResult["injuries"];
	performance: MatchResult["performance"];
};

export type JournalEntry = {
	matchId: string;
	date: string;
	seed: string;
	engineVersion: string;
	modelVersion: string;
	homeTid: number;
	awayTid: number;
	homeAbbrev: string;
	awayAbbrev: string;
	score: [number, number];
	simHash: string;
	replayable: boolean;
	overtimes: number;
	trajectoryRef: string | null;
};

export type MatchRecordMeta = {
	matchId?: string;
	createdAt?: string;
	trajectoryRef?: string | null;
};

/** Identifiant stable : date + ligue + match + 8 caracteres du hash. */
export const buildMatchId = (result: MatchResult): string => {
	const league = (result as unknown as { league?: MatchOptions["league"] }).league;
	const date = new Date(0).toISOString().slice(0, 10);
	const lid = league?.lid ?? 0;
	const gid = league?.gid ?? 0;
	return `m_${date}_lg${lid}_g${gid}_${result.simHash.replace(/^sha256:/, "").slice(0, 8)}`;
};

export const createMatchRecord = (
	result: MatchResult,
	meta: MatchRecordMeta = {},
): MatchRecord => {
	const [homeTeam, awayTeam] = result.boxScore.teams;
	return {
		schema: MATCH_RECORD_SCHEMA,
		matchId: meta.matchId ?? buildMatchId(result),
		createdAt: meta.createdAt ?? new Date().toISOString(),
		seed: result.seed,
		engineVersion: result.engineVersion,
		modelVersion: result.modelVersion,
		policyId: result.policyId,
		policyVersion: result.policyVersion,
		policyFallbacks: result.policyFallbacks,
		simHash: result.simHash,
		league: (result as unknown as { league?: MatchOptions["league"] }).league ?? {},
		teams: {
			home: { tid: homeTeam.tid, abbrev: homeTeam.abbrev, pts: homeTeam.pts },
			away: { tid: awayTeam.tid, abbrev: awayTeam.abbrev, pts: awayTeam.pts },
		},
		trajectoryRef: meta.trajectoryRef ?? null,
		overtimes: result.overtimes,
		scoreByPeriod: result.scoreByPeriod,
		boxScore: result.boxScore,
		advancedStats: result.advancedStats,
		events: result.events,
		injuries: result.injuries,
		performance: result.performance,
	};
};

export const toJournalEntry = (record: MatchRecord, trajectoryAvailable: boolean): JournalEntry => ({
	matchId: record.matchId,
	date: record.createdAt,
	seed: record.seed,
	engineVersion: record.engineVersion,
	modelVersion: record.modelVersion,
	homeTid: record.teams.home.tid,
	awayTid: record.teams.away.tid,
	homeAbbrev: record.teams.home.abbrev,
	awayAbbrev: record.teams.away.abbrev,
	score: [record.teams.home.pts, record.teams.away.pts],
	simHash: record.simHash,
	replayable: record.engineVersion === ENGINE_VERSION && (trajectoryAvailable || true),
	overtimes: record.overtimes,
	trajectoryRef: record.trajectoryRef,
});

/** Journal des matchs : index consultable et serialisable. */
export class MatchJournal {
	entries: JournalEntry[];
	records: Map<string, MatchRecord>;

	constructor(entries: JournalEntry[] = [], records: Map<string, MatchRecord> = new Map()) {
		this.entries = entries;
		this.records = records;
	}

	add(record: MatchRecord, trajectoryAvailable = false): JournalEntry {
		const entry = toJournalEntry(record, trajectoryAvailable);
		const existing = this.entries.findIndex((candidate) => candidate.matchId === record.matchId);
		if (existing >= 0) {
			this.entries[existing] = entry;
		} else {
			this.entries.push(entry);
		}
		this.records.set(record.matchId, record);
		return entry;
	}

	/** Du plus recent au plus ancien. */
	list(): JournalEntry[] {
		return this.entries.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
	}

	get(matchId: string): MatchRecord | undefined {
		return this.records.get(matchId);
	}

	findBySeed(seed: string): MatchRecord | undefined {
		const entry = this.entries.find((candidate) => candidate.seed === seed);
		return entry ? this.records.get(entry.matchId) : undefined;
	}

	toJSON(): { schema: string; count: number; entries: JournalEntry[] } {
		return { schema: "zengm2d.journal.v1", count: this.entries.length, entries: this.list() };
	}

	static fromJSON(payload: { entries?: JournalEntry[] }): MatchJournal {
		return new MatchJournal(payload.entries ?? []);
	}
}

export type MatchStore = {
	save(record: MatchRecord, trajectory?: TrajectoryFrame[]): void;
	load(matchId: string): MatchRecord | undefined;
	loadTrajectory(matchId: string): TrajectoryFrame[] | undefined;
	list(): JournalEntry[];
};

/** Stockage memoire (tests, worker ZenGM avant ecriture definitive). */
export class MemoryMatchStore implements MatchStore {
	journal: MatchJournal;
	trajectories: Map<string, TrajectoryFrame[]>;

	constructor(journal = new MatchJournal()) {
		this.journal = journal;
		this.trajectories = new Map();
	}

	save(record: MatchRecord, trajectory?: TrajectoryFrame[]): void {
		this.journal.add(record, Boolean(trajectory));
		if (trajectory) {
			this.trajectories.set(record.matchId, trajectory);
		}
	}

	load(matchId: string): MatchRecord | undefined {
		return this.journal.get(matchId);
	}

	loadTrajectory(matchId: string): TrajectoryFrame[] | undefined {
		return this.trajectories.get(matchId);
	}

	list(): JournalEntry[] {
		return this.journal.list();
	}
}

/**
 * Rejoue un match enregistre depuis sa graine et sa version de moteur.
 * Exige une fonction de re-simulation (injectee) afin de rester pur.
 */
export const replayMatch = (
	record: MatchRecord,
	rebuild: (seed: string) => MatchOptions,
	options?: { allowDifferentEngineVersion?: boolean },
): MatchResult => {
	if (!options?.allowDifferentEngineVersion && record.engineVersion !== ENGINE_VERSION) {
		throw new UnreplayableMatchError(
			`match ${record.matchId} enregistre avec le moteur ${record.engineVersion}, version courante ${ENGINE_VERSION}`,
		);
	}
	const simulation = new MatchSimulation(rebuild(record.seed));
	return simulation.run();
};

export const verifyReplay = (
	record: MatchRecord,
	rebuild: (seed: string) => MatchOptions,
): { identical: boolean; expected: string; actual: string } => {
	const replayed = replayMatch(record, rebuild);
	return { identical: replayed.simHash === record.simHash, expected: record.simHash, actual: replayed.simHash };
};
