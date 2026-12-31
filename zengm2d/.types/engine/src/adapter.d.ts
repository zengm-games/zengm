import type { PlayerInput, TeamInput } from "./types.ts";
export type AdapterLeagueLike = {
    players?: unknown[];
    teams?: unknown[];
    season?: number;
};
export type AdapterPlayerLike = {
    pid: number;
    name?: string;
    firstName?: string;
    lastName?: string;
    pos?: string;
    ratings?: number[];
    jerseyNumber?: number;
    injury?: {
        gamesRemaining?: number;
        type?: string;
        playingThrough?: boolean;
    };
    tid?: number;
};
export declare const arrayToPlayerInput: (player: AdapterPlayerLike) => PlayerInput;
export declare const validateLeagueState: (league: AdapterLeagueLike) => void;
/**
 * Construit les entrees du moteur pour deux equipes. Les joueurs sont filtres
 * par `tid` et convertis ; l'effectif disponible est verifie avant simulation.
 */
export declare const leagueToMatchInputs: (league: AdapterLeagueLike, homeTid: number, awayTid: number, options?: {
    minAvailable?: number;
}) => {
    home: TeamInput;
    away: TeamInput;
};
