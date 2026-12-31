/**
 * Tactiques d'equipe cote ZenGM (UI + worker). Le schema et les regles de
 * bornage vivent dans le moteur (`zengm2d/engine/src/tactics.ts`) : ce module
 * ne fait que les re-exporter et fournir la forme brute sauvegardee par equipe.
 */
import {
	PLAY_ACTIONS,
	PLAY_PRESETS,
	PLAYER_ROLES,
	neutralTeamTactics,
	resolveTeamTactics,
	type PlayAction,
	type PlaySet,
	type PlayerRole,
	type ResolvedTacticsRule,
	type ResolvedTeamTactics,
	type TacticsRuleInput,
	type TeamTactics,
} from "../../zengm2d/engine/src/tactics.ts";
import type { TacticDrawing } from "../../zengm2d/engine/src/tacticConstraints.ts";

export {
	PLAY_ACTIONS,
	PLAY_PRESETS,
	PLAYER_ROLES,
	neutralTeamTactics,
	resolveTeamTactics,
};
export type {
	PlayAction,
	PlaySet,
	PlayerRole,
	ResolvedTacticsRule,
	ResolvedTeamTactics,
	TacticsRuleInput,
	TeamTactics,
	TacticDrawing,
};

/** Tactiques neutres au format sauvegarde (meme comportement que sans tactiques). */
export const defaultTeamTactics = (): TeamTactics => ({
	drawings: [],
	plans: [],
	offense: {
		tempo: 50,
		shotProfile: { threePointer: 1, atRim: 1, lowPost: 1, midRange: 1 },
		pickAndRollRate: 50,
		transition: 50,
		ballMovement: 50,
		activeSet: null,
		clutchSet: null,
		clutchZone: null,
		playbook: [],
		roles: {},
	},
	defense: {
		coverage: { drop: 50, switch: 50, ice: 50 },
		helpDepth: 50,
		pressure: 50,
	},
});

/** Nettoie/borde une tactique venue de l'UI, d'une sauvegarde ou du reseau. */
export const normalizeTeamTactics = (raw?: TeamTactics | null): TeamTactics => {
	const resolved = resolveTeamTactics(raw);
	const roles: Record<string, PlayerRole> = {};
	for (const [pid, role] of Object.entries(resolved.offense.roles)) {
		roles[pid] = role;
	}
	return {
		drawings: structuredClone(resolved.drawings),
		plans: resolved.plans.map((rule) => {
			const out: TacticsRuleInput = {
				when: { ...rule.when },
				offense: {
					...(rule.offense.activeSet !== undefined
						? { activeSet: rule.offense.activeSet?.name ?? null }
						: {}),
					...(rule.offense.zone ? { zone: rule.offense.zone } : {}),
					...(rule.offense.tempo !== null ? { tempo: rule.offense.tempo } : {}),
				},
			};
			if (rule.defense.coverage) {
				out.defense = { coverage: { ...rule.defense.coverage } };
			}
			return out;
		}),
		offense: {
			tempo: resolved.offense.tempo,
			shotProfile: { ...resolved.offense.shotProfile },
			pickAndRollRate: resolved.offense.pickAndRollRate,
			transition: resolved.offense.transition,
			ballMovement: resolved.offense.ballMovement,
			activeSet: resolved.offense.activeSet?.name ?? null,
			clutchSet: resolved.offense.clutchSet?.name ?? null,
			clutchZone: resolved.offense.clutchZone ?? null,
			playbook: resolved.offense.playbook.map((set) => ({ ...set })),
			roles,
		},
		defense: {
			coverage: { ...resolved.defense.coverage },
			helpDepth: resolved.defense.helpDepth,
			pressure: resolved.defense.pressure,
			...(resolved.defense.stopperPid !== null
				? { stopperPid: resolved.defense.stopperPid }
				: {}),
			...(resolved.defense.matchups.length > 0
				? { matchups: resolved.defense.matchups.map((m) => ({ ...m })) }
				: {}),
			...(resolved.defense.clutchCoverage
				? { clutchCoverage: { ...resolved.defense.clutchCoverage } }
				: {}),
		},
	};
};

export const ZONE_LABELS: Record<
	"threePointer" | "atRim" | "lowPost" | "midRange",
	string
> = {
	threePointer: "3-Point",
	atRim: "At Rim",
	lowPost: "Low Post",
	midRange: "Mid-Range",
};

export const ROLE_LABELS: Record<PlayerRole, string> = {
	creator: "Creator (primary handler)",
	roller: "Roller (screener)",
	post: "Post player",
	spotUp: "Spot-up shooter",
	cutter: "Cutter",
	stopper: "Defensive stopper",
};

export const ACTION_LABELS: Record<PlayAction, string> = {
	pickAndRoll: "Pick and Roll",
	postUp: "Post Up",
	iso: "Isolation",
	motion: "Motion",
	fiveOut: "Five Out",
};

export type ParsedTacticBoard =
	| { ok: true; name?: string; drawings: TacticDrawing[] }
	| { ok: false; error: string };

/**
 * Lit un schema exporte par la vue tactique autonome (objet TacticBoard ou
 * tableau de schemas, ou reponse localStorage `zengm2d.tactics.v1`) et en
 * extrait les dessins a importer dans les tactiques d'equipe.
 */
export const parseTacticBoardDrawings = (text: string): ParsedTacticBoard => {
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch (error) {
		return { ok: false, error: `JSON invalide : ${(error as Error).message}` };
	}
	let board: any = parsed;
	if (Array.isArray(parsed)) {
		board = parsed.find(
			(entry: any) =>
				entry && typeof entry === "object" && Array.isArray(entry.drawings),
		);
	}
	if (!board || typeof board !== "object" || !Array.isArray(board.drawings)) {
		return {
			ok: false,
			error:
				"Aucun dessin trouve : collez un schema exporte depuis la vue tactique (champ drawings).",
		};
	}
	if (board.schema !== undefined && board.schema !== "zengm2d.tactic.v1") {
		return {
			ok: false,
			error: `Schema inconnu : ${String(board.schema)}.`,
		};
	}
	if (board.drawings.length === 0) {
		return { ok: false, error: "Le schema ne contient aucun dessin." };
	}
	return {
		ok: true,
		...(typeof board.name === "string" ? { name: board.name } : {}),
		drawings: board.drawings as TacticDrawing[],
	};
};
