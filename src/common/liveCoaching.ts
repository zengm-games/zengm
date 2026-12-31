/**
 * Contrat de la session de match en direct avec coaching (V2) entre le worker
 * et la vue LiveGame : etat de session, payloads de segment et commandes de
 * coaching (temps-morts, changements de tactiques).
 */
import type { CoachingCommand } from "../../zengm2d/engine/src/coaching.ts";
import type { TeamTactics } from "./tactics.ts";
import type { Zengm2dReplayDescriptor } from "./zengm2dReplay.basketball.ts";

export type LiveSessionInfo = {
	gid: number;
	/** `quarter` = segment simule jusqu'a la fin d'une periode ; `finished` = match termine. */
	status: "quarter" | "finished";
	/** Derniere periode terminee (1..4, 5+ = prolongations). */
	completedPeriod: number;
	/** Prochaine periode a jouer (dans l'ordre moteur) ou periode finale si termine. */
	nextPeriod: number;
	/** Tick moteur de la fin du segment simule. */
	tick: number;
	/** Score moteur, ordre moteur [domicile, exterieur]. */
	score: [number, number];
	/** Temps-morts restants, ordre moteur [domicile, exterieur]. */
	timeoutsLeft: [number, number];
	/** Cote moteur de l'equipe du joueur (0 = domicile, 1 = exterieur). */
	userSide: 0 | 1;
	/** Tactiques brutes en vigueur par cote moteur. */
	tactics: { home?: TeamTactics; away?: TeamTactics };
	/** Nombre total de plays cumules (pour decouper les deltas). */
	totalPlays: number;
	confetti: boolean;
	simHash?: string;
};

export type LiveDeltaPayload = {
	ok: true;
	/** Nouveaux plays play-by-play a partir du nombre consomme par l'UI. */
	events: any[];
	info: LiveSessionInfo;
	/** Timeline complete des commandes de coaching (pour le rejeu 2D). */
	coaching: CoachingCommand[];
};

export type LiveStartPayload = {
	initialBoxScore: any;
	events: any[];
	zengm2d: Zengm2dReplayDescriptor;
	confetti: boolean;
	otl: boolean;
	quarterLength: number;
	coaching: CoachingCommand[];
	info: LiveSessionInfo;
};

export type LiveNextSegmentParam = {
	gid: number;
	consumedPlays: number;
	tactics?: { home?: TeamTactics; away?: TeamTactics };
};

export type LiveTimeoutParam = {
	gid: number;
	team: 0 | 1;
	tick: number;
	consumedPlays: number;
};

export type LiveApplyTacticsParam = {
	gid: number;
	team: 0 | 1;
	tactics: TeamTactics;
	tick: number;
	consumedPlays: number;
};
