/**
 * Stockage fichier des matchs (Node). Les trajectoires sont ecrites separement
 * pour garder l'index lisible, et referencees par `trajectoryRef`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { MatchRecord, MatchStore, JournalEntry } from "./matchStore.ts";
import { MatchJournal } from "./matchStore.ts";
import type { TrajectoryFrame } from "../engine/src/types.ts";

export class FileMatchStore implements MatchStore {
	dir: string;
	journal: MatchJournal;

	constructor(dir: string) {
		this.dir = dir;
		mkdirSync(dir, { recursive: true });
		mkdirSync(join(dir, "trajectory"), { recursive: true });
		const indexPath = join(dir, "journal.json");
		if (existsSync(indexPath)) {
			const payload = JSON.parse(readFileSync(indexPath, "utf8"));
			this.journal = MatchJournal.fromJSON(payload);
		} else {
			this.journal = new MatchJournal();
		}
		// Recharge les enregistrements presents sur le disque.
		for (const entry of this.journal.list()) {
			const file = join(dir, `${entry.matchId}.json`);
			if (existsSync(file)) {
				this.journal.records.set(entry.matchId, JSON.parse(readFileSync(file, "utf8")));
			}
		}
	}

	save(record: MatchRecord, trajectory?: TrajectoryFrame[]): void {
		const trajectoryRef =
			trajectory && trajectory.length > 0 ? `trajectory/${record.matchId}.json` : record.trajectoryRef;
		const stored: MatchRecord = { ...record, trajectoryRef: trajectoryRef ?? null };
		writeFileSync(join(this.dir, `${stored.matchId}.json`), `${JSON.stringify(stored, null, 2)}\n`);
		if (trajectory && trajectory.length > 0 && trajectoryRef) {
			writeFileSync(join(this.dir, trajectoryRef), `${JSON.stringify(trajectory)}\n`);
		}
		this.journal.add(stored, Boolean(trajectory && trajectory.length > 0));
		writeFileSync(join(this.dir, "journal.json"), `${JSON.stringify(this.journal.toJSON(), null, 2)}\n`);
	}

	load(matchId: string): MatchRecord | undefined {
		const file = join(this.dir, `${matchId}.json`);
		if (!existsSync(file)) {
			return undefined;
		}
		return JSON.parse(readFileSync(file, "utf8"));
	}

	loadTrajectory(matchId: string): TrajectoryFrame[] | undefined {
		const record = this.load(matchId);
		if (!record?.trajectoryRef) {
			return undefined;
		}
		const file = join(this.dir, record.trajectoryRef);
		if (!existsSync(file)) {
			return undefined;
		}
		return JSON.parse(readFileSync(file, "utf8"));
	}

	list(): JournalEntry[] {
		return this.journal.list();
	}
}
