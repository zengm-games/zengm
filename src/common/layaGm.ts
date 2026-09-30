/**
 * Contrat laya GM — miroir TypeScript de `zengm2d/gm/contract.py`.
 *
 * Schemas versionnes et valides des deux cotes :
 *  - entree  : `zengm2d.gm-context.v1`  (etat de franchise construit par le worker)
 *  - sortie  : `zengm2d.gm-decision.v1` (decision contrainte par des choix fermes)
 *
 * Toute sortie hors contrat est rejetee par le pont : le moteur de jeu ne recoit
 * jamais une decision invalide (repli deterministe sur les regles locales).
 */

export const LAYA_GM_CONTEXT_SCHEMA = "zengm2d.gm-context.v1" as const;
export const LAYA_GM_DECISION_SCHEMA = "zengm2d.gm-decision.v1" as const;
export const LAYA_GM_ADAPTER_VERSION = "laya-gm-adapter-1.0.0" as const;

/**
 * Cadence des passes GM : les equipes IA ne decident qu'une fois tous les N
 * jours simules (`runGmDay`). Le serveur Python (`zengm2d/gm/serve.py`) pose la
 * meme cadence de son cote ; l'UI s'en sert pour expliquer le journal.
 */
export const LAYA_GM_PASS_EVERY_N_DAYS = 7 as const;

export type LayaStrategy = "contend" | "retool" | "rebuild";
export type LayaTradeFocus = "star" | "depth" | "picks" | "none";
export type LayaCapMove = "extend_core" | "clear_space" | "stand_pat";
export type LayaRotation = "win_now" | "develop_youth";

export const LAYA_STRATEGIES: LayaStrategy[] = ["contend", "retool", "rebuild"];
export const LAYA_TRADE_FOCI: LayaTradeFocus[] = [
	"star",
	"depth",
	"picks",
	"none",
];
export const LAYA_CAP_MOVES: LayaCapMove[] = [
	"extend_core",
	"clear_space",
	"stand_pat",
];
export const LAYA_ROTATIONS: LayaRotation[] = ["win_now", "develop_youth"];

export type LayaGmContext = {
	schema: typeof LAYA_GM_CONTEXT_SCHEMA;
	teamId: number;
	abbrev: string;
	record: {
		wins: number;
		losses: number;
	};
	winPct: number;
	gamesLeft: number;
	finances: {
		capSpace: number;
		payroll: number;
		luxuryTaxLine: number;
		overTax: boolean;
	};
	roster: {
		size: number;
		avgAge: number;
		coreAge: number;
		starOvr: number;
		injuredCount: number;
		draftPicksNext: number;
	};
	phase: string;
	seed: number;
};

export type LayaGmDecisionCore = {
	strategy: LayaStrategy;
	tradeFocus: LayaTradeFocus;
	capMove: LayaCapMove;
	rotation: LayaRotation;
};

/** Stance de trade d'un GM laya, jusqu'a la prochaine passe. */
export type LayaTradeHint = {
	tradeFocus: LayaTradeFocus;
	capMove: LayaCapMove;
};

export type LayaGmDecision = {
	schema: typeof LAYA_GM_DECISION_SCHEMA;
	adapterVersion: string;
	decision: LayaGmDecisionCore;
	source: "laya" | "rules" | "fallback" | "guarded";
	latencyMs: number;
	note: string;
	confidences: Record<string, number>;
};

// ---------------------------------------------------------------- serveur GM

/** Reponse de la sonde `GET /ping` du serveur GM local. */
export type LayaGmPing = {
	ok: boolean;
	ready: boolean;
	backend: "laya" | "rules" | null;
	modelVersion: string | null;
	adapterVersion: string;
	loadError: string | null;
	loadSeconds: number | null;
};

export type LayaGmDecideRequest = {
	contexts: LayaGmContext[];
	outcome?: string;
};

export type LayaGmDecideAnswer = {
	teamId: number;
	decision: LayaGmDecision | null;
	error?: string;
};

export type LayaGmDecideResponse = {
	answers: LayaGmDecideAnswer[];
};

/** Definition d'une question laya (choix ferme, score ordinal, binaire noul). */
export type LayaQuestionDef = {
	type: "choice" | "score" | "noul";
	instructions: string;
	criteria?: unknown;
};

export type LayaAnswer = {
	type: "choice" | "score" | "noul";
	confidence: number;
	choice?: string;
	score?: number;
	noul?: number;
	probabilities?: Record<string, number>;
	legend?: Record<string, string>;
	action?: {
		act_probability: number;
	};
};

export type LayaScoreRequest = {
	states: {
		id: string;
		text: string;
	}[];
	questions: Record<string, LayaQuestionDef>;
};

export type LayaScoreResponse = {
	answers: Record<string, Record<string, LayaAnswer>>;
};
