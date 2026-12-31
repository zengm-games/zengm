/**
 * Flux de trajectoire `zengm2d.trajectory.v1` (spec section 10.1).
 * Le rendu ne consomme que ces frames et les evenements : jamais l'etat interne.
 */
export type TrajectoryMode = "none" | "full" | number;
export declare const parseTrajectoryMode: (mode: "none" | "full" | number | undefined) => TrajectoryMode;
export declare const shouldRecordFrame: (mode: TrajectoryMode, tick: number) => boolean;
/** Frequence effective du flux enregistre (Hz de temps de jeu). */
export declare const trajectorySampleRate: (mode: TrajectoryMode, ticksPerSecond: number) => number;
