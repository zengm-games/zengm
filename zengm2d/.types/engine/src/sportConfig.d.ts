/**
 * Configuration sportive du moteur (spec section 4).
 * Le moteur n'est pas code en dur pour un sport : tout passe par ce contrat.
 */
export type SportConfig = {
    sport: "basketball";
    name: string;
    ticksPerSecond: number;
    dt: number;
    numPeriods: number;
    periodSeconds: number;
    overtimeSeconds: number;
    maxOvertimes: number;
    shotClock: number;
    shotClockOffensiveRebound: number;
    foulOutLimit: number;
    teamFoulsForPenalty: number;
    threePointRadius: number;
    courtLength: number;
    courtWidth: number;
    timeScale: number;
    numPlayersOnCourt: number;
};
export declare const NBA_CONFIG: SportConfig;
export declare const FIBA_CONFIG: SportConfig;
