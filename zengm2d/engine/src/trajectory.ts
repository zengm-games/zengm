/**
 * Flux de trajectoire `zengm2d.trajectory.v1` (spec section 10.1).
 * Le rendu ne consomme que ces frames et les evenements : jamais l'etat interne.
 */
export type TrajectoryMode = "none" | "full" | number;

export const parseTrajectoryMode = (mode: "none" | "full" | number | undefined): TrajectoryMode => {
	if (mode === undefined) {
		return "none";
	}
	if (mode === "none" || mode === "full") {
		return mode;
	}
	if (typeof mode === "number" && mode >= 1 && Number.isFinite(mode)) {
		return Math.floor(mode);
	}
	throw new Error(`recordTrajectory invalide : ${String(mode)}`);
};

export const shouldRecordFrame = (mode: TrajectoryMode, tick: number): boolean => {
	if (mode === "none") {
		return false;
	}
	if (mode === "full") {
		return true;
	}
	return tick % mode === 0;
};

/** Frequence effective du flux enregistre (Hz de temps de jeu). */
export const trajectorySampleRate = (mode: TrajectoryMode, ticksPerSecond: number): number => {
	if (mode === "none") {
		return 0;
	}
	if (mode === "full") {
		return ticksPerSecond;
	}
	return ticksPerSecond / mode;
};
