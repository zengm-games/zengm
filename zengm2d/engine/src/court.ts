/**
 * Geometrie du terrain (spec section 3). Unites : metres.
 * Repere : x dans [0, courtLength] (longueur), y dans [0, courtWidth].
 * L'origine est au coin : panier 0 cote x petit, panier 1 cote x grand.
 */
import type { SportConfig } from "./sportConfig.ts";

export const HOOP_X_INSET = 1.575; // distance du panier au fond
export const RIM_HEIGHT = 3.05;
export const RIM_RADIUS = 0.2286;
export const BACKBOARD_OFFSET = 0.375;
export const BACKBOARD_HALF_WIDTH = 0.9;
export const BALL_RADIUS = 0.12;
export const PAINT_WIDTH = 4.9;
export const PAINT_DEPTH = 5.8;
export const FREE_THROW_DEPTH = 4.6;
export const CENTER_CIRCLE_RADIUS = 1.8;
export const MIN_PLAYER_MARGIN = 0.5;

export type Vec2 = { x: number; y: number };

export const hopPositions = (cfg: SportConfig): Vec2[] => [
	{ x: HOOP_X_INSET, y: cfg.courtWidth / 2 },
	{ x: cfg.courtLength - HOOP_X_INSET, y: cfg.courtWidth / 2 },
];

/** Panier attaque par une equipe (change a la mi-temps). */
export const attackHoopIndex = (team: 0 | 1, period: number): 0 | 1 => {
	const firstHalf = period <= 2;
	const attacksRight = (team === 0) === firstHalf;
	return attacksRight ? 1 : 0;
};

export const attackHoop = (
	team: 0 | 1,
	period: number,
	cfg: SportConfig,
): Vec2 => {
	return hopPositions(cfg)[attackHoopIndex(team, period)];
};

export const defensiveHoop = (
	team: 0 | 1,
	period: number,
	cfg: SportConfig,
): Vec2 => {
	return hopPositions(cfg)[attackHoopIndex(team, period) === 1 ? 0 : 1];
};

export const distance = (a: Vec2, b: Vec2): number =>
	Math.hypot(a.x - b.x, a.y - b.y);

export const distanceToHoop = (p: Vec2, hoop: Vec2): number =>
	distance(p, hoop);

/** Rayon de l'arc a 3 points a la hauteur y (l'arc est circulaire). */
export const isThreePoint = (
	p: Vec2,
	hoop: Vec2,
	cfg: SportConfig,
): boolean => {
	return distance(p, hoop) > cfg.threePointRadius;
};

/** Position de lancer franc (index 0..2, 0 = premier). */
export const freeThrowSpot = (hoop: Vec2, index: number): Vec2 => {
	const dir = hoop.x < 15 ? 1 : -1; // vers le milieu du terrain
	return {
		x: hoop.x + dir * (FREE_THROW_DEPTH - HOOP_X_INSET) + (index === 0 ? 0 : 0),
		y: hoop.y,
	};
};

export const clampPosition = (
	x: number,
	y: number,
	cfg: SportConfig,
): Vec2 => ({
	x: Math.min(
		Math.max(x, MIN_PLAYER_MARGIN),
		cfg.courtLength - MIN_PLAYER_MARGIN,
	),
	y: Math.min(
		Math.max(y, MIN_PLAYER_MARGIN),
		cfg.courtWidth - MIN_PLAYER_MARGIN,
	),
});

export const isOutOfBounds = (
	x: number,
	y: number,
	cfg: SportConfig,
): boolean => x < 0 || x > cfg.courtLength || y < 0 || y > cfg.courtWidth;

/** Zone de rebond attendue selon le type de tir (spec section 6.5). */
export const reboundSpot = (
	shotType: string,
	hoop: Vec2,
	shortSide: boolean,
	cfg: SportConfig,
): Vec2 => {
	const towardCenter = hoop.x < cfg.courtLength / 2 ? 1 : -1;
	if (shotType === "threePointer") {
		const radius = shortSide ? 4.2 : 6.4;
		return {
			x: hoop.x + towardCenter * radius * 0.75,
			y: hoop.y + (shortSide ? -2.6 : 2.6),
		};
	}
	if (shotType === "atRim" || shotType === "putBack" || shotType === "tipIn") {
		return {
			x: hoop.x + towardCenter * (shortSide ? 0.9 : 1.5),
			y: hoop.y + (shortSide ? -0.8 : 0.8),
		};
	}
	const radius = shortSide ? 3.2 : 5.0;
	return {
		x: hoop.x + towardCenter * radius * 0.7,
		y: hoop.y + (shortSide ? -1.8 : 1.8),
	};
};

/** Aire de l'enveloppe convexe de `points` (m^2) ; 0 si moins de 3 points. */
export const hullArea = (points: Vec2[]): number => {
	if (points.length < 3) {
		return 0;
	}
	const sorted = points.slice().sort((a, b) => a.x - b.x || a.y - b.y);
	const cross = (o: Vec2, a: Vec2, b: Vec2): number =>
		(a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
	const lower: Vec2[] = [];
	for (const p of sorted) {
		while (
			lower.length >= 2 &&
			cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0
		) {
			lower.pop();
		}
		lower.push(p);
	}
	const upper: Vec2[] = [];
	for (const p of sorted.reverse()) {
		while (
			upper.length >= 2 &&
			cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0
		) {
			upper.pop();
		}
		upper.push(p);
	}
	const poly = lower.slice(0, -1).concat(upper.slice(0, -1));
	let area = 0;
	for (let i = 0; i < poly.length; i++) {
		const a = poly[i];
		const b = poly[(i + 1) % poly.length];
		area += a.x * b.y - b.x * a.y;
	}
	return Math.abs(area) / 2;
};

/**
 * Sous-ensemble de `k` spots qui s'epargne le mieux mutuellement (distance
 * minimale entre deux hommes maximisee, porteur inclus dans la comparaison).
 * Deterministe et sans RNG : c'est la definition du spacing — cinq hommes qui
 * occupent cinq couloirs — et l'appariement « le plus loin du porteur » ne la
 * donnait pas (deux hommes du meme cote, corner oppose laisse vacant). A score
 * egal, le premier sous-ensemble dans l'ordre d'indice gagne.
 */
export const widestSpotSubset = (
	spots: Vec2[],
	handler: Vec2,
	k: number,
): Vec2[] => {
	if (k <= 0) {
		return [];
	}
	if (k >= spots.length) {
		return spots.slice();
	}
	let best: Vec2[] = spots.slice(0, k);
	let bestSeparation = -Infinity;
	let bestArea = -Infinity;
	const picked: Vec2[] = [];
	const examine = (from: number): void => {
		if (picked.length === k) {
			const pts = [...picked, handler];
			let separation = Infinity;
			for (let i = 0; i < pts.length; i++) {
				for (let j = i + 1; j < pts.length; j++) {
					separation = Math.min(separation, distance(pts[i], pts[j]));
				}
			}
			// Second critere, a separation egale : la surface couverte. Sans lui
			// l'ordre d'indice gagneait a chaque fois, ce qui laissait la tete de
			// raquette vide (quatre hommes entre la ligne de fond et les slots,
			// 21-24 m2 d'enveloppe la ou la carte en offre 50).
			const area = hullArea(pts);
			if (
				separation > bestSeparation + 1e-9 ||
				(Math.abs(separation - bestSeparation) <= 1e-9 && area > bestArea)
			) {
				bestSeparation = separation;
				bestArea = area;
				best = picked.slice();
			}
			return;
		}
		for (
			let i = from;
			i < spots.length && picked.length + (spots.length - i) >= k;
			i++
		) {
			picked.push(spots[i]);
			examine(i + 1);
			picked.pop();
		}
	};
	examine(0);
	return best;
};

/**
 * Emplacements de spacing en attaque pour une equipe (relatifs au panier).
 *
 * Carte de demi-terrain reelle : les deux coins contre la ligne de fond, les
 * slots sur l'arc cote ailes, le poste sur son block, la tete au-dela de l'arc.
 * L'ancienne carte placait les « coins » a 7,6 m de profondeur et 6 m lateral :
 * des ailes profondes, pas des corners.
 *
 * Avoir la carte ne suffit pas — l'aire d'enveloppe realisee depend de qui occupe
 * quel spot, d'ou `widestSpotSubset` ci-dessus.
 *
 * Ces spots sont des positions de spacing, jamais des positions de tir : notre arc
 * est modele par un cercle de rayon `threePointRadius`, donc un vrai coin NBA (6,7
 * m) y est interieur. Le point de tir du porteur reste decide par `zoneTarget`, qui
 * respecte l'arc — deplacer les spots ne change pas la distribution des tirs.
 */
export const OFFENSE_SPOTS = (hoop: Vec2, cfg: SportConfig): Vec2[] => {
	const towardCenter = hoop.x < cfg.courtLength / 2 ? 1 : -1;
	// Mesure 1.13.0 : l'enveloppe plafonnait a 57 m2 au p90 (reel 76) meme quand
	// les cinq hommes sont a leurs spots — la carte etait trop rentree. Coins
	// contre la touche, ailes au-dela de l'arc (8,8 m du panier), tete reculee
	// a 10,2 m.
	const cornerY = MIN_PLAYER_MARGIN + 0.35;
	return [
		{ x: hoop.x + towardCenter * 1.9, y: hoop.y - 3.4 }, // poste bas, block
		{ x: hoop.x + towardCenter * 1.5, y: cornerY }, // corner gauche, sur la ligne de fond
		{ x: hoop.x + towardCenter * 1.5, y: cfg.courtWidth - cornerY }, // corner droit
		{ x: hoop.x + towardCenter * 6.8, y: hoop.y - 5.5 }, // slot / aile gauche
		{ x: hoop.x + towardCenter * 6.8, y: hoop.y + 5.5 }, // slot / aile droite
		{ x: hoop.x + towardCenter * 10.2, y: hoop.y }, // tete de raquette
	];
};
