/**
 * Lecture de l'espace libre autour du porteur (moteur 1.26.0).
 *
 * Le moteur ne dispose pas d'une carte d'occupation : il derive ici, de la
 * geometrie courante, les notions dont la decision et le mouvement ont besoin :
 *   - couloir degage vers le cercle (boulevard) ;
 *   - encombrement de la raquette ;
 *   - situation d'isolement et avantage de dribble 1v1.
 * Fonction pure, deterministe, sans RNG.
 */
import type { Vec2 } from "../court.ts";
import type { PolicyPlayerView, PolicyView } from "./policy.ts";

export type OpenSpace = {
	/** Distance minimale d'un defenseur au segment porteur -> panier (m). */
	rimLaneClearance: number;
	/** 0 = couloir bouche, 1 = couloir large. */
	rimLaneOpen: number;
	/** Defenses dans la raquette (rayon 4,9 m autour du panier). */
	paintDefenders: number;
	/** Distance du defenseur le plus proche du porteur. */
	nearestDefenderDist: number;
	/** Pid du defenseur le plus proche (null si aucun). */
	nearestDefenderPid: number | null;
	/** Vrai si le couloir porteur -> panier est libre (boulevard). */
	boulevard: boolean;
	/** Vrai si le porteur est isole face a son defenseur (pas d'aide proche). */
	isolation: boolean;
	/**
	 * Avantage de dribble du porteur sur son defenseur direct :
	 * ballHandling - defense du defenseur (positif = porteur superieur).
	 */
	isolationAdvantage: number;
	/** Distance du panier. */
	distanceToHoop: number;
};

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

const pointToSegment = (p: Vec2, a: Vec2, b: Vec2): number => {
	const abx = b.x - a.x;
	const aby = b.y - a.y;
	const len2 = abx * abx + aby * aby || 1;
	const t = Math.max(
		0,
		Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2),
	);
	return Math.hypot(p.x - (a.x + abx * t), p.y - (a.y + aby * t));
};

/** Distance minimale d'un defenseur au rayon porteur -> panier, avec fenetre. */
export const RIM_LANE_MIN_CLEARANCE_M = 0.9;
export const RIM_LANE_FULL_CLEARANCE_M = 2.7;
export const PAINT_RADIUS_M = 4.9;
export const ISOLATION_MAX_NEAR_M = 2.4;
export const ISOLATION_MIN_HELP_M = 4.0;
export const BOULEVARD_OPEN = 0.75;

export const computeOpenSpace = (
	players: readonly PolicyPlayerView[],
	handlerPid: number | null,
	hoop: Vec2,
): OpenSpace => {
	const handler =
		handlerPid === null
			? null
			: (players.find((p) => p.pid === handlerPid && p.onCourt) ?? null);
	const empty: OpenSpace = {
		rimLaneClearance: 0,
		rimLaneOpen: 0,
		paintDefenders: 0,
		nearestDefenderDist: Infinity,
		nearestDefenderPid: null,
		boulevard: false,
		isolation: false,
		isolationAdvantage: 0,
		distanceToHoop: 0,
	};
	if (!handler) {
		return empty;
	}
	const distanceToHoop = Math.hypot(handler.x - hoop.x, handler.y - hoop.y);
	let clearance = Infinity;
	let nearestDist = Infinity;
	let nearestPid: number | null = null;
	let nearestDefender: PolicyPlayerView | null = null;
	let helpDist = Infinity;
	let paintDefenders = 0;
	for (const d of players) {
		if (!d.onCourt || d.team === handler.team) {
			continue;
		}
		const dd = Math.hypot(d.x - handler.x, d.y - handler.y);
		if (dd < nearestDist) {
			helpDist = nearestDist;
			nearestDist = dd;
			nearestPid = d.pid;
			nearestDefender = d;
		} else if (dd < helpDist) {
			helpDist = dd;
		}
		// Le couloir s'arrete au porteur/panier : on ignore un defenseur colle
		// au porteur (il ne bloque pas le chemin apres lui) pour ne pas rendre
		// le boulevard impossible des que le defenseur direct est au contact.
		const along =
			((d.x - handler.x) * (hoop.x - handler.x) +
				(d.y - handler.y) * (hoop.y - handler.y)) /
			Math.max(1e-6, distanceToHoop);
		if (along > 0 && along < distanceToHoop + 0.5) {
			clearance = Math.min(clearance, pointToSegment(d, handler, hoop));
		}
		if (Math.hypot(d.x - hoop.x, d.y - hoop.y) < PAINT_RADIUS_M) {
			paintDefenders++;
		}
	}
	if (!Number.isFinite(clearance)) {
		clearance = 6;
	}
	const rimLaneOpen = clamp01(
		(clearance - RIM_LANE_MIN_CLEARANCE_M) /
			(RIM_LANE_FULL_CLEARANCE_M - RIM_LANE_MIN_CLEARANCE_M),
	);
	const ballHandling = handler.attrs.ballHandling ?? 50;
	const defenseSkill = nearestDefender ? nearestDefender.attrs.defense : 50;
	const isolationAdvantage = ballHandling - defenseSkill;
	return {
		rimLaneClearance: clearance,
		rimLaneOpen,
		paintDefenders,
		nearestDefenderDist: nearestDist,
		nearestDefenderPid: nearestPid,
		// Un vrai boulevard : couloir large, aucun defenseur dans la raquette,
		// porteur nettement detache de son defenseur, et pas depuis le milieu
		// de terrain. Sans ces quatre conditions, le moindre sag declenchait
		// un drive et l'attaque marquait 143 pts/match (mesure 1.26.0).
		boulevard:
			clearance >= 3.5 &&
			distanceToHoop <= 9 &&
			nearestDist >= 3.0 &&
			paintDefenders === 0,
		isolation:
			nearestDist <= ISOLATION_MAX_NEAR_M && helpDist >= ISOLATION_MIN_HELP_M,
		isolationAdvantage,
		distanceToHoop,
	};
};

/** Fallback pour les vues synthetiques qui ne portent pas `space`. */
export const spaceOf = (view: PolicyView): OpenSpace =>
	view.space ?? computeOpenSpace(view.players, view.handlerPid, view.hoop);
