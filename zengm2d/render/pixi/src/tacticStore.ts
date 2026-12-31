/**
 * Stockage local des schemas tactiques (localStorage), avec repli memoire
 * si le stockage est indisponible (mode prive, quota).
 */
import type { TacticBoard } from "./tacticModel.ts";
import { validateBoard } from "./tacticModel.ts";

const KEY = "zengm2d.tactics.v1";

export type StorageStatus = "localStorage" | "memoire";

export class TacticStore {
	private memory: TacticBoard[] = [];
	private usable: StorageStatus;
	onChange?: (entries: TacticBoard[]) => void;

	constructor() {
		try {
			const probe = `${KEY}.probe`;
			window.localStorage.setItem(probe, "1");
			window.localStorage.removeItem(probe);
			this.usable = "localStorage";
		} catch {
			this.usable = "memoire";
		}
	}

	get status(): StorageStatus {
		return this.usable;
	}

	private readAll(): TacticBoard[] {
		if (this.usable === "memoire") {
			return this.memory;
		}
		try {
			const raw = window.localStorage.getItem(KEY);
			if (!raw) {
				return [];
			}
			const parsed = JSON.parse(raw) as TacticBoard[];
			return Array.isArray(parsed) ? parsed : [];
		} catch {
			// Enregistrement global corrompu : on isole au lieu de bloquer.
			return [];
		}
	}

	private writeAll(boards: TacticBoard[]): boolean {
		if (this.usable === "memoire") {
			this.memory = boards;
			this.onChange?.(boards);
			return true;
		}
		try {
			window.localStorage.setItem(KEY, JSON.stringify(boards));
			this.onChange?.(boards);
			return true;
		} catch {
			// Quota depasse / stockage devenu indisponible : repli memoire.
			this.usable = "memoire";
			this.memory = boards;
			this.onChange?.(boards);
			return false;
		}
	}

	list(): TacticBoard[] {
		return this.readAll().sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
	}

	save(board: TacticBoard): { ok: true; warning?: string } | { ok: false; error: string } {
		const check = validateBoard(board);
		if (!check.ok) {
			return { ok: false, error: check.error };
		}
		const boards = this.readAll().filter((candidate) => candidate.id !== board.id);
		boards.push({ ...board, updatedAt: new Date().toISOString() });
		const persisted = this.writeAll(boards);
		return persisted
			? { ok: true }
			: { ok: true, warning: "Stockage navigateur indisponible : sauvegarde en mémoire pour cette session uniquement." };
	}

	load(id: string): { ok: true; board: TacticBoard } | { ok: false; error: string } {
		const found = this.readAll().find((candidate) => candidate.id === id);
		if (!found) {
			return { ok: false, error: "Schéma introuvable (il a peut-être été supprimé)." };
		}
		const check = validateBoard(found);
		return check.ok ? { ok: true, board: check.board } : { ok: false, error: check.error };
	}

	delete(id: string): { ok: true } | { ok: false; error: string } {
		const boards = this.readAll();
		const next = boards.filter((candidate) => candidate.id !== id);
		if (next.length === boards.length) {
			return { ok: false, error: "Schéma introuvable, suppression annulée." };
		}
		this.writeAll(next);
		return { ok: true };
	}
}
