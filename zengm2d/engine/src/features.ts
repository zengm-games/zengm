/**
 * Features du modele (spec section 12.2) — voir `FEATURE_SCHEMA`.
 * L'ordre est fige : toute evolution doit changer la version du schema.
 *
 * v2 : 134 features (10 joueurs x 12 + contexte 14), 10 actions dont un PASS
 *      global (le destinataire etait choisi par une regle hors modele).
 * v3 : 144 features (10 joueurs x 13 + contexte 14), 13 actions.
 *      - feature joueur n 13 : stamina COURANTE [0..1]. Le schema v2 ne portait
 *        que `endurance` statique : le modele ne pouvait pas voir la fatigue
 *        dans laquelle la decision est prise, alors que l'heuristique evalue
 *        chaque tir avec `stamina` (`heuristic.ts`).
 *      - PASS eclate en PASS_TO_0..3 (slots = coequipiers sur le terrain,
 *        index par pid croissant, porteur exclu, cf. `passTargets`). Avec le
 *        PASS global, le reseau ne choisissait JAMAIS le destinataire : son
 *        plafond sur la passe etait structurellement sous l'heuristique.
 */
import type { EngineAttributes } from "./attributes.ts";
import type { Vec2 } from "./court.ts";
import type { SportConfig } from "./sportConfig.ts";
import type { TeamSide } from "./types.ts";

export const FEATURE_SCHEMA = "zengm2d.feature-schema.v3";
export const PLAYER_FEATURE_COUNT = 13;
export const CONTEXT_FEATURE_COUNT = 14;
export const FEATURE_COUNT = 10 * PLAYER_FEATURE_COUNT + CONTEXT_FEATURE_COUNT; // 144

export const ACTIONS = [
	"HOLD",
	"DRIBBLE_TO",
	"PASS_TO_0",
	"PASS_TO_1",
	"PASS_TO_2",
	"PASS_TO_3",
	"SHOOT_AT_RIM",
	"SHOOT_LOW_POST",
	"SHOOT_MID_RANGE",
	"SHOOT_THREE",
	"SCREEN",
	"CUT",
	"SPOT_UP",
];

export const ACTION_COUNT = ACTIONS.length;

/** Nombre de slots de passe (4 coequipiers en 5v5, format du vecteur de features). */
export const PASS_SLOT_COUNT = 4;

/** Actions de tir (tir de champ, par zone). */
export const SHOOT_ACTIONS = [
	"SHOOT_AT_RIM",
	"SHOOT_LOW_POST",
	"SHOOT_MID_RANGE",
	"SHOOT_THREE",
] as const;

export const isShootAction = (action: string): boolean =>
	(SHOOT_ACTIONS as readonly string[]).includes(action);

export const isPassAction = (action: string): boolean =>
	action.startsWith("PASS_TO_");

/** Slot d'une action PASS_TO_<k> ; -1 si ce n'est pas une action de passe. */
export const passSlotOf = (action: string): number => {
	if (!isPassAction(action)) {
		return -1;
	}
	const slot = Number(action.slice("PASS_TO_".length));
	return Number.isInteger(slot) && slot >= 0 && slot < PASS_SLOT_COUNT
		? slot
		: -1;
};

export type FeaturePlayer = {
	pid: number;
	team: TeamSide;
	x: number;
	y: number;
	vx: number;
	vy: number;
	attrs: EngineAttributes;
	/** Reserve d'effort courante [0..100] (schema v3). */
	stamina: number;
};

export type FeatureContext = {
	/** Exactement 10 joueurs, ordre : equipe 0 (5) puis equipe 1 (5). */
	players: FeaturePlayer[];
	ball: { x: number; y: number; z: number; holderId: number | null };
	hoop: Vec2;
	opponentHoop: Vec2;
	shotClock: number;
	period: number;
	clockRemaining: number;
	scoreDiff: number;
	possession: TeamSide;
	defendersInPaint: number;
	openShotQuality: number;
	/** Secondes ecoulees dans la possession (schema v2). */
	possessionElapsed?: number;
	/** Instant de tir vise par le plan de possession (schema v2). */
	plannedShotAt?: number;
	cfg: SportConfig;
};

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const clamp11 = (v: number): number => (v < -1 ? -1 : v > 1 ? 1 : v);

/**
 * Normalisation : toutes les valeurs sont ramenees dans [-1, 1] ou [0, 1] pour
 * que l'entrainement soit stable sans couche de normalisation supplementaire.
 */
export const buildFeatureVector = (ctx: FeatureContext): number[] => {
	const out: number[] = [];
	const len = Math.max(1, ctx.cfg.courtLength);

	for (let i = 0; i < 10; i++) {
		const p = ctx.players[i];
		const dx = (p.x - ctx.ball.x) / len;
		const dy = (p.y - ctx.ball.y) / ctx.cfg.courtWidth;
		const distToBall = Math.hypot(p.x - ctx.ball.x, p.y - ctx.ball.y) / 30;
		const distToHoop = Math.hypot(p.x - ctx.hoop.x, p.y - ctx.hoop.y) / 30;
		out.push(
			clamp11(dx),
			clamp11(dy),
			clamp01(distToBall),
			clamp01(distToHoop),
			clamp11(p.vx / 10),
			clamp11(p.vy / 10),
			p.attrs.speed / 100,
			(p.attrs.midShooting + p.attrs.threeShooting) / 200,
			p.attrs.passing / 100,
			p.attrs.defense / 100,
			p.attrs.rebounding / 100,
			p.attrs.endurance / 100,
			clamp01(p.stamina / 100),
		);
	}

	out.push(
		clamp01(ctx.shotClock / 24),
		clamp01(ctx.period / 4),
		clamp01(ctx.clockRemaining / ctx.cfg.periodSeconds),
		clamp11(ctx.scoreDiff / 20),
		ctx.possession === 0 ? 0 : 1,
		clamp01(ctx.defendersInPaint / 5),
		clamp01(
			Math.min(
				...ctx.players
					.filter((p) => p.team !== ctx.possession)
					.map((p) => Math.hypot(p.x - ctx.ball.x, p.y - ctx.ball.y)),
			) / 5,
		),
		clamp01(ctx.openShotQuality),
		clamp01(ctx.ball.x / ctx.cfg.courtLength),
		clamp01(ctx.ball.y / ctx.cfg.courtWidth),
		clamp01(ctx.ball.z / 3.05),
		clamp01(Math.hypot(ctx.ball.x - ctx.hoop.x, ctx.ball.y - ctx.hoop.y) / 10),
		// v2 : le rythme devient un signal d'entree du modele (spec J7).
		// Contextes sans plan de possession (poses speciales) : valeur neutre 0.
		clamp01((ctx.possessionElapsed ?? 0) / 24),
		clamp01((ctx.plannedShotAt ?? 0) / 24),
	);

	return out;
};
