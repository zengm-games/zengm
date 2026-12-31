/**
 * Generateurs de donnees deterministes (equipes, joueurs, ligue minimale).
 * Utilises par le CLI, le harnais de calibration, les tests et la demo.
 * Aucun nom ou visuel de ligue reelle n'est reproduit (perimetre du projet).
 */
import { Rng } from "./rng.ts";
import type { PlayerInput, TeamInput } from "./types.ts";
import type { AdapterLeagueLike } from "./adapter.ts";

const POSITIONS = ["PG", "SG", "SF", "PF", "C", "G", "F", "C", "SG", "PF"];

export const syntheticPlayer = (pid: number, rng: Rng, overall = 60, pos = "F"): PlayerInput => {
	const ratings = [
		overall + rng.int(-8, 10),
		overall + rng.int(-10, 8),
		overall + rng.int(-12, 12),
		overall + rng.int(-10, 10),
		overall + rng.int(-10, 8),
		overall + rng.int(-12, 12),
		overall + rng.int(-12, 12),
		overall + rng.int(-14, 14),
		overall + rng.int(-12, 12),
		overall + rng.int(-14, 14),
		overall + rng.int(-10, 10),
		overall + rng.int(-10, 10),
		overall + rng.int(-10, 10),
		overall + rng.int(-12, 12),
		overall + rng.int(-10, 10),
	].map((v) => Math.max(1, Math.min(100, v)));
	return {
		pid,
		name: `Joueur ${pid}`,
		pos,
		jerseyNumber: (pid % 55) + 1,
		ratings,
	};
};

export const syntheticTeam = (tid: number, seed: string, overall = 60, size = 10): TeamInput => {
	const rng = new Rng(seed);
	const players: PlayerInput[] = [];
	for (let i = 0; i < size; i++) {
		players.push(
			syntheticPlayer(tid * 100 + i + 1, rng.channel("player", tid, i), overall, POSITIONS[i % POSITIONS.length]),
		);
	}
	return {
		tid,
		abbrev: tid === 0 ? "HOM" : "AWY",
		name: tid === 0 ? "Equipe Domicile" : "Equipe Exterieur",
		players,
	};
};

export const syntheticTeams = (seed: number, overall = 60): { home: TeamInput; away: TeamInput } => ({
	home: syntheticTeam(0, `team:${seed}:0`, overall),
	away: syntheticTeam(1, `team:${seed}:1`, overall),
});

/** Sauvegarde de ligue minimale, au format attendu par l'adaptateur ZenGM. */
export const syntheticLeague = (
	seed = 7,
	overall = 60,
	opts?: { injuryCount?: number; rosterSize?: number },
): AdapterLeagueLike => {
	const { home, away } = syntheticTeams(seed, overall);
	const players: Array<Record<string, unknown>> = [];
	for (const team of [home, away]) {
		for (const p of team.players) {
			players.push({ ...p, tid: team.tid });
		}
	}
	const injuryCount = opts?.injuryCount ?? 0;
	for (let i = 0; i < injuryCount; i++) {
		players[i] = { ...players[i], injury: { gamesRemaining: 3 } };
	}
	return {
		season: 2026,
		teams: [
			{ tid: 0, abbrev: "HOM", region: "Home", name: "Home" },
			{ tid: 1, abbrev: "AWY", region: "Away", name: "Away" },
		],
		players: opts?.rosterSize ? players.slice(0, opts.rosterSize * 2) : players,
	};
};
