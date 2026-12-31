/**
 * Generateurs de donnees deterministes (equipes, joueurs, ligue minimale).
 * Utilises par le CLI, le harnais de calibration, les tests et la demo.
 * Aucun nom ou visuel de ligue reelle n'est reproduit (perimetre du projet).
 */
import { Rng } from "./rng.ts";
import type { PlayerInput, TeamInput } from "./types.ts";
import type { AdapterLeagueLike } from "./adapter.ts";
export declare const syntheticPlayer: (pid: number, rng: Rng, overall?: number, pos?: string) => PlayerInput;
export declare const syntheticTeam: (tid: number, seed: string, overall?: number, size?: number) => TeamInput;
export declare const syntheticTeams: (seed: number, overall?: number) => {
    home: TeamInput;
    away: TeamInput;
};
/** Sauvegarde de ligue minimale, au format attendu par l'adaptateur ZenGM. */
export declare const syntheticLeague: (seed?: number, overall?: number, opts?: {
    injuryCount?: number;
    rosterSize?: number;
}) => AdapterLeagueLike;
