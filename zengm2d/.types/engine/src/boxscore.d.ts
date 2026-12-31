/**
 * Box score et statistiques avancees (spec section 9).
 * Les cles sont celles attendues par ZenGM (writeGameStats).
 */
import type { AdvancedStats, BoxScoreTeam, PlayerStats, SimPlayer, TeamStats } from "./types.ts";
export declare const createEmptyPlayerStats: () => PlayerStats;
export declare const createEmptyTeamStats: () => TeamStats;
/** Hollinger Game Score : indicateur synthetique de performance individuelle. */
export declare const gameScore: (s: PlayerStats) => number;
export type BoxScoreExtras = {
    pointsInPaint: [number, number];
    fastBreakPoints: [number, number];
    secondChancePoints: [number, number];
    benchPoints: [number, number];
    leadChanges: number;
    ties: number;
    largestLead: [number, number];
};
export declare const buildBoxScore: (players: SimPlayer[], teamStats: [TeamStats, TeamStats], teamMeta: [{
    tid: number;
    abbrev: string;
    name: string;
}, {
    tid: number;
    abbrev: string;
    name: string;
}], overtimes: number, scoreByPeriod: Array<[number, number]>, extras: BoxScoreExtras, foulsByPeriod: [number[], number[]]) => {
    teams: [BoxScoreTeam, BoxScoreTeam];
    overtimes: number;
    scoreByPeriod: Array<[number, number]>;
};
/** Minutes d'equipe jouees (5 joueurs x duree du match). */
export declare const teamMinutes: (periods: number, periodSeconds: number, overtimes: number, overtimeSeconds: number) => number;
export declare const computeAdvancedStats: (teamStats: [TeamStats, TeamStats], extras: BoxScoreExtras, minutes: number) => AdvancedStats;
