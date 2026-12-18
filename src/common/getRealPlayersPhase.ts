import { PHASE, REAL_PLAYERS_INFO } from "./constants.ts";
import type { Phase } from "./types.ts";

// Starting in the regular season is only possible for the real season currently being played. Otherwise, use the closest phase that is possible: the playoffs of the latest season, if they can be shared yet, or the preseason.
export const getRealPlayersPhase = ({
	inProgressSeason,
	phase,
	season,
}: {
	// undefined if no real regular season is in progress
	inProgressSeason: number | undefined;
	phase: Phase;
	season: number;
}): Phase => {
	if (phase !== PHASE.REGULAR_SEASON || season === inProgressSeason) {
		return phase;
	}

	if (
		REAL_PLAYERS_INFO &&
		season === REAL_PLAYERS_INFO.MAX_SEASON &&
		REAL_PLAYERS_INFO.MAX_PHASE >= PHASE.PLAYOFFS
	) {
		return PHASE.PLAYOFFS;
	}

	return PHASE.PRESEASON;
};
