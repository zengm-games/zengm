/**
 * Transformation monde (metres) -> ecran (pixels CSS).
 * Le ratio du terrain est toujours conserve : le rendu ne se desynchronise pas
 * quand la fenetre change de taille (spec section 10.3).
 */
import type { SportConfig } from "../../engine/src/sportConfig.ts";

export type CourtTransform = {
	scale: number;
	offsetX: number;
	offsetY: number;
	courtLength: number;
	courtWidth: number;
};

export type Viewport = {
	cssWidth: number;
	cssHeight: number;
	dpr: number;
	backingWidth: number;
	backingHeight: number;
};

export const fitCourt = (
	cssWidth: number,
	cssHeight: number,
	cfg: SportConfig,
	padding = 26,
): CourtTransform => {
	const availableWidth = Math.max(1, cssWidth - padding * 2);
	const availableHeight = Math.max(1, cssHeight - padding * 2);
	const scale = Math.min(availableWidth / cfg.courtLength, availableHeight / cfg.courtWidth);
	return {
		scale,
		offsetX: (cssWidth - cfg.courtLength * scale) / 2,
		offsetY: (cssHeight - cfg.courtWidth * scale) / 2,
		courtLength: cfg.courtLength,
		courtWidth: cfg.courtWidth,
	};
};

export const toScreenX = (t: CourtTransform, x: number): number => t.offsetX + x * t.scale;
export const toScreenY = (t: CourtTransform, y: number): number => t.offsetY + y * t.scale;

export const toWorld = (t: CourtTransform, sx: number, sy: number): { x: number; y: number } => ({
	x: (sx - t.offsetX) / t.scale,
	y: (sy - t.offsetY) / t.scale,
});

/**
 * Mesure la taille CSS reelle et le ratio de pixels de l'ecran.
 * Le redimensionnement ne reinitialise ni la lecture ni le tick courant :
 * seule la transformation change.
 */
export const measureViewport = (
	element: { clientWidth: number; clientHeight: number; width: number; height: number },
	devicePixelRatio = 1,
): Viewport => {
	const cssWidth = Math.max(1, Math.round(element.clientWidth || element.width));
	const cssHeight = Math.max(1, Math.round(element.clientHeight || element.height));
	const dpr = Math.min(3, Math.max(1, devicePixelRatio));
	return {
		cssWidth,
		cssHeight,
		dpr,
		backingWidth: Math.round(cssWidth * dpr),
		backingHeight: Math.round(cssHeight * dpr),
	};
};

/** Interpolation lineaire, utilisee pour lisser la trajectoire entre deux ticks. */
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export const clamp = (value: number, min: number, max: number): number =>
	value < min ? min : value > max ? max : value;
