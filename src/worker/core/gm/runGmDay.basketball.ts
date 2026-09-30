/**
 * Couche laya « GM vivants » (basket) — appelee une fois par jour simule depuis
 * `play.ts` (cbSaveResults, dayOver), avant le travail IA existant.
 *
 * Contrat de non-regression, calque sur le pont zengm2d :
 *  - reglage `laya` sur "off" -> no-op immediat, zero fetch ;
 *  - serveur GM absent ou silencieux -> comportement natif preserve ;
 *  - decision d'une equipe hors contrat ou absurde -> repli regles locales
 *    (rules.basketball.ts, miroir du Python) pour cette equipe uniquement ;
 *  - aucune exception ne remonte vers la boucle de jeu.
 *
 * Effets gameplay reels :
 *  - `strategy` -> `team.strategy` ("contending"/"rebuilding") : lu par
 *    freeAgents.autoSign, ValueChangeCalculator et updateStrategies ;
 *  - `tradeFocus`/`capMove` -> biais de trade (betweenAiTeams) jusqu'a la
 *    prochaine passe ;
 *  - `rotation` -> preference jeunes/veterans dans autoSign.
 *
 * Determinisme : le modele est deterministe (3 passes identiques verifiees),
 * le journal JSONL cote serveur garde l'audit complet des decisions.
 */
import { PHASE, PHASE_TEXT } from "../../../common/constants.ts";
import {
	LAYA_GM_DECISION_SCHEMA,
	LAYA_GM_PASS_EVERY_N_DAYS,
	type LayaCapMove,
	type LayaGmDecisionCore,
	type LayaRotation,
	type LayaTradeFocus,
} from "../../../common/layaGm.ts";
import type { Conditions, GameResults } from "../../../common/types.ts";
import { idb } from "../../db/index.ts";
import { g, helpers, logEvent } from "../../util/index.ts";
import { buildFranchiseContexts } from "./franchiseContext.basketball.ts";
import {
	getLayaLog,
	recordLayaNotice,
	recordLayaPass,
	type LayaDecisionRecord,
	type LayaDecisionSource,
} from "./layaLog.ts";
import { layaDecideBatch } from "./layaServer.ts";
import { runGmNarrative } from "./narrative.basketball.ts";
import {
	businessViolations,
	rulesDecision,
	validateLayaDecisionCore,
} from "./rules.basketball.ts";

export type TradeHint = {
	tradeFocus: LayaTradeFocus;
	capMove: LayaCapMove;
};

const PASS_EVERY_N_DAYS = LAYA_GM_PASS_EVERY_N_DAYS;
const STRATEGY_MAP: Record<
	LayaGmDecisionCore["strategy"],
	"contending" | "rebuilding" | undefined
> = {
	contend: "contending",
	rebuild: "rebuilding",
	retool: undefined, // le GM decide de retoucher : on garde la strategie courante
};

// Stance des GM jusqu'a la prochaine passe (biais adviser, non persiste :
// recalcule tous les PASS_EVERY_N_DAYS jours, perdu a l'undo sans consequence).
const tradeHints = new Map<number, TradeHint>();
const rotationHints = new Map<number, LayaRotation>();
let lastKnownDay = 0;

export const getTradeHints = (): Record<number, TradeHint> | undefined =>
	tradeHints.size > 0 ? Object.fromEntries(tradeHints) : undefined;

export const getAutoSignHints = (): Record<number, LayaRotation> | undefined =>
	rotationHints.size > 0 ? Object.fromEntries(rotationHints) : undefined;

/**
 * Journal des decisions (voir `layaLog.ts`) : consomme par l'UI via le pont
 * `layaBridge` (Tools > God Mode).
 */
export { getLayaLog };
export type { LayaLogSnapshot } from "./layaLog.ts";
export type { LayaLogResult } from "./layaLog.ts";

export const runGmDay = async (
	results: GameResults[],
	conditions?: Conditions,
): Promise<void> => {
	if (g.get("laya") !== "on") {
		return;
	}

	const day =
		results.length > 0 && typeof results[0].day === "number"
			? results[0].day
			: lastKnownDay;
	lastKnownDay = day;
	const phase = g.get("phase");

	// Fil narratif : saison reguliere, apres trade deadline et playoffs.
	if (
		phase === PHASE.REGULAR_SEASON ||
		phase === PHASE.AFTER_TRADE_DEADLINE ||
		phase === PHASE.PLAYOFFS
	) {
		await runGmNarrative(results, conditions);
	}

	// Decisions GM : passe complete batch, periodicite reduite pour limiter
	// la charge du serveur local (une passe ~4 s pour 30 equipes).
	if (phase !== PHASE.REGULAR_SEASON && phase !== PHASE.AFTER_TRADE_DEADLINE) {
		return;
	}
	if (day % PASS_EVERY_N_DAYS !== 0) {
		return;
	}

	const userTids = g.get("userTids");
	const teams = await idb.cache.teams.getAll();
	const aiTids = teams
		.filter((t) => !t.disabled && !userTids.includes(t.tid))
		.map((t) => t.tid);
	if (aiTids.length === 0) {
		return;
	}

	const contexts = await buildFranchiseContexts(aiTids, day);
	if (contexts.length === 0) {
		return;
	}
	const answers = await layaDecideBatch(contexts, "day");
	if (answers === null) {
		// Serveur GM absent ou muet : comportement natif preserve.
		recordLayaNotice(
			`Serveur GM injoignable ou muet (jour ${day}) : aucune decision laya appliquee, le jeu continue normalement.`,
		);
		return;
	}

	const decisions: LayaDecisionRecord[] = [];

	for (const answer of answers) {
		const ctx = contexts.find((c) => c.teamId === answer.teamId);
		if (!ctx) {
			continue;
		}

		let core: LayaGmDecisionCore;
		let source: LayaDecisionSource = "laya";
		let note: string | undefined;
		try {
			const raw = answer.decision;
			if (raw === null || raw.schema !== LAYA_GM_DECISION_SCHEMA) {
				throw new Error(answer.error ?? "decision manquante");
			}
			core = validateLayaDecisionCore(raw.decision);
			// Defense en profondeur : le serveur applique deja le garde-fou metier,
			// on le rejoue cote moteur.
			const violations = businessViolations(ctx, core);
			if (violations.length > 0) {
				throw new Error(`garde-fou metier : ${violations[0]}`);
			}
		} catch (error) {
			// Decision illisible ou refusee : regles locales pour cette equipe.
			core = rulesDecision(ctx);
			source = "rules";
			note = error instanceof Error ? error.message : String(error);
		}

		const applied = await applyDecision(answer.teamId, core, conditions);

		decisions.push({
			tid: answer.teamId,
			abbrev: applied?.abbrev ?? ctx.abbrev,
			source,
			strategy: core.strategy,
			tradeFocus: core.tradeFocus,
			capMove: core.capMove,
			rotation: core.rotation,
			...(note === undefined ? {} : { note }),
			changedStrategy: applied?.changedStrategy ?? false,
		});
	}

	recordLayaPass({
		timestamp: new Date().toISOString(),
		season: g.get("season"),
		day,
		phase,
		phaseText: PHASE_TEXT[phase],
		teams: contexts.length,
		decisions,
	});
};

type AppliedDecision = {
	abbrev: string;
	changedStrategy: boolean;
};

const applyDecision = async (
	tid: number,
	core: LayaGmDecisionCore,
	conditions?: Conditions,
): Promise<AppliedDecision | undefined> => {
	const t = await idb.cache.teams.get(tid);
	if (!t) {
		return undefined;
	}

	let changedStrategy = false;
	const newStrategy = STRATEGY_MAP[core.strategy];
	if (newStrategy !== undefined && t.strategy !== newStrategy) {
		t.strategy = newStrategy;
		await idb.cache.teams.put(t);
		changedStrategy = true;
		logEvent(
			{
				type: "info",
				text: `The <a href="${helpers.leagueUrl([
					"roster",
					t.abbrev,
				])}">${t.region} ${t.name}</a> front office has committed to a ${
					core.strategy === "contend" ? "win-now" : "rebuild"
				} approach.`,
				tids: [tid],
				score: 6,
				saveToDb: true,
				showNotification: false,
			},
			conditions,
		);
	}

	tradeHints.set(tid, { tradeFocus: core.tradeFocus, capMove: core.capMove });
	rotationHints.set(tid, core.rotation);

	return { abbrev: t.abbrev, changedStrategy };
};
