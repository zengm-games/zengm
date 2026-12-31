/**
 * Coaching en direct (moteur 1.24.0) : les commandes du coach (temps-mort,
 * changement de tactiques) sont des entrees DETERMINISTES du moteur, pas des
 * evenements hors bande. Une commande porte le tick moteur (nombre de ticks
 * deja executes) a partir duquel elle s'applique : le meme match rejoue avec
 * la meme liste de commandes produit exactement le meme deroulement, et un
 * `simHash` identique.
 *
 * Discipline heritee du reste du moteur : sans commande, rien ne change. Un
 * match sans coaching garde exactement les evenements, la box score et le
 * `simHash` de la version precedente.
 */
import type { TeamSide } from "./types.ts";
import type { TeamTactics } from "./tactics.ts";

export type CoachingCommand =
	| {
			/** Tick moteur (ticks executes) a partir duquel la commande s'applique. */
			tick: number;
			kind: "timeout";
			team: TeamSide;
	  }
	| {
			tick: number;
			kind: "tactics";
			team: TeamSide;
			tactics: TeamTactics;
	  };

/** Nombre de temps-morts par equipe (meme valeur que ZenGM : 2). */
export const DEFAULT_TIMEOUTS_PER_TEAM = 2;

/**
 * Stamina rendue aux joueurs sur le terrain par un temps-mort. Un temps-mort
 * dure quelques minutes de temps reel ; c'est l'equivalent d'une poignee de
 * secondes de jeu (le drain de base est 0,055 pt/s, ~0,03 en moyenne avec
 * l'endurance). Valeur bornee : un temps-mort soulage, il ne remet pas un
 * joueur a 100.
 */
export const TIMEOUT_STAMINA_RECOVERY = 8;
