/**
 * Journal des decisions GM Laya (basket) — ce que les GM ont decide, garde en
 * memoire du worker pour etre consulte dans l'UI (Tools > God Mode).
 *
 * Pourquoi ce journal : la couche laya modifie `team.strategy`, les biais de
 * trade et les preferences de rotation *en arriere-plan* (une passe toutes les
 * 7 journees simulees, sans ecran dedie). Sans trace, impossible de comprendre
 * pourquoi une equipe IA change de cap, ni de voir qu'un serveur GM muet fait
 * tourner les regles locales de repli. Le serveur Python garde de son cote
 * l'audit complet (`zengm2d/gm/data/gm-decisions.jsonl`) ; ce journal-ci est la
 * vue cote jeu, persistee seulement le temps de la session (comme les hints).
 *
 * Determinisme : aucune influence sur la simulation, uniquement de la lecture
 * apres coup (`getLayaLog`) — un journal vide doit etre un cas normal.
 */
import type { Phase } from "../../../common/types.ts";

export type LayaDecisionSource = "laya" | "rules";
export type LayaDecisionRecord = {
	tid: number;
	abbrev: string;
	/** "laya" = decision du modele ; "rules" = repli regles locales. */
	source: LayaDecisionSource;
	strategy: string;
	tradeFocus: string;
	capMove: string;
	rotation: string;
	/** Raison du repli (decision invalide, garde-fou metier, latence...). */
	note?: string;
	/** La strategie de l'equipe a effectivement change lors de cette passe. */
	changedStrategy: boolean;
};

export type LayaPassRecord = {
	timestamp: string;
	season: number;
	day: number;
	phase: Phase;
	/** Libelle de phase pret a afficher (PHASE_TEXT cote worker). */
	phaseText: string;
	/** Nombre d'equipes IA evaluees pendant la passe. */
	teams: number;
	decisions: LayaDecisionRecord[];
};

export type LayaNotice = {
	timestamp: string;
	text: string;
};

export type LayaLogSnapshot = {
	passes: LayaPassRecord[];
	notices: LayaNotice[];
};

/**
 * Payload expose a l'UI : snapshot + etat du reglage, pour que l'ecran puisse
 * expliquer pourquoi le journal est vide.
 */
export type LayaLogResult = LayaLogSnapshot & {
	enabled: boolean;
};

/** Bornes memoire : l'UI n'affiche que les dernieres passes. */
export const LAYA_LOG_MAX_PASSES = 12;
export const LAYA_LOG_MAX_NOTICES = 20;

const passes: LayaPassRecord[] = [];
const notices: LayaNotice[] = [];

export const recordLayaPass = (pass: LayaPassRecord): void => {
	passes.unshift(pass);
	if (passes.length > LAYA_LOG_MAX_PASSES) {
		passes.length = LAYA_LOG_MAX_PASSES;
	}
};

/** Incident de la couche laya (serveur muet, erreur de transport...). */
export const recordLayaNotice = (text: string): void => {
	// Le serveur absent repete la meme erreur a chaque passe : on ne garde
	// qu'un exemplaire consecutif (avec son horodatage de premiere vue).
	if (notices[0]?.text === text) {
		return;
	}
	notices.unshift({ timestamp: new Date().toISOString(), text });
	if (notices.length > LAYA_LOG_MAX_NOTICES) {
		notices.length = LAYA_LOG_MAX_NOTICES;
	}
};

export const getLayaLog = (): LayaLogSnapshot => ({
	passes: [...passes],
	notices: [...notices],
});

/** Remise a zero (tests, nouvelle ligue). */
export const resetLayaLog = (): void => {
	passes.length = 0;
	notices.length = 0;
};
