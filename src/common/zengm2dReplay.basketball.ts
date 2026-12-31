/**
 * Descripteur de rejeu d'un match simule par le moteur 2D zengm2d (basket).
 *
 * Pourquoi un descripteur plutot que la trajectoire : le moteur est deterministe
 * (meme graine + memes entrees => meme match, verifie par `simHash`). Transferer
 * la trajectoire coute ~30 Mo par match ; transferer l'entree du moteur coute
 * ~3 Ko et permet de reconstruire le match a l'identique.
 *
 * Ce module est pur (aucune dependance au worker ni au DOM) : il est partage par
 * le worker ZenGM (simulation) et par l'UI (visionneuse 2D, rejeu).
 */
import type {
	MatchOptions,
	TeamInput,
} from "../../zengm2d/engine/src/types.ts";
import type { MatchPolicy } from "../../zengm2d/engine/src/policy/policy.ts";
import type { SportConfig } from "../../zengm2d/engine/src/sportConfig.ts";
import type { TeamTactics } from "./tactics.ts";
import type { CoachingCommand } from "../../zengm2d/engine/src/coaching.ts";

/** Politique ayant produit le match : le rejeu doit utiliser la meme. */
export type Zengm2dPolicySelection = "heuristic" | "neural" | "neural-rl";

export type Zengm2dReplayDescriptor = {
	engineVersion: string;
	modelVersion: string;
	policyId: string;
	/** Choix a rejouer (derniere version du descripteur ; absent = heuristique). */
	policySelection?: Zengm2dPolicySelection;
	seed: string;
	simHash: string;
	config: SportConfig;
	injuryPerPlayerMinute: number;
	neutralSite: boolean;
	home: TeamInput;
	away: TeamInput;
	/** Tactiques d'equipe utilisees pour ce match (absentes = neutres). */
	tactics?: {
		home?: TeamTactics;
		away?: TeamTactics;
	};
	/**
	 * Commandes de coaching en direct (temps-morts, changements de tactiques)
	 * appliquees pendant le match. Absent = match joue sans coaching.
	 */
	coaching?: CoachingCommand[];
};

/**
 * Decimation par defaut de la trajectoire pour le rendu : 1 frame toutes les 6
 * ticks, soit 10 images par seconde de temps de jeu (60 ticks/s de base).
 */
export const DEFAULT_TRAJECTORY_DECIMATION = 6;

/**
 * Reconstruit les options du moteur a partir d'un descripteur. Pur : le meme
 * appel produit le meme match que celui d'origine dans le worker, a condition
 * de fournir la meme `policy` (voir `policySelection`) — sans quoi le match
 * rejoue est celui de l'heuristique, pas celui du modele.
 */
export const engineOptionsFromReplay = (
	replay: Zengm2dReplayDescriptor,
	options: {
		recordTrajectory?: "none" | "full" | number;
		policy?: MatchPolicy;
	} = {},
): MatchOptions => ({
	seed: replay.seed,
	home: replay.home,
	away: replay.away,
	config: replay.config,
	recordTrajectory: options.recordTrajectory ?? "none",
	injuryPerPlayerMinute: replay.injuryPerPlayerMinute,
	modelVersion: replay.modelVersion,
	neutralSite: replay.neutralSite,
	...(replay.tactics ? { tactics: replay.tactics } : {}),
	...(replay.coaching ? { coaching: replay.coaching } : {}),
	...(options.policy ? { policy: options.policy } : {}),
});
