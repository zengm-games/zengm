/**
 * Parquet dynamique : les teintes du bois, des zones peintes et des accents
 * sont derivees des couleurs des equipes (domicile = hote du terrain).
 *
 * Contrainte de lisibilite (spec) : quelle que soit la couleur (y compris
 * sombre), le marquage jaune, les pions et les textes restent lisibles —
 * la teinte du bois est eclaircie/assombie vers une fourchette de luminance
 * [0.55, 0.78] et desatiree vers le bois naturel.
 */
import { Container, Graphics, Sprite, type Texture } from "pixi.js";
import { COURT } from "./courtTheme.ts";
import {
	BACKBOARD_HALF,
	hoopMarkings,
	RIM_RADIUS,
} from "../../src/courtLines.ts";
import { REF_THEME } from "./theme.ts";

export type RGB = { r: number; g: number; b: number };

export const hexToRgb = (hex: string): RGB => {
	const value = hex.replace("#", "").trim();
	const full =
		value.length === 3
			? value
					.split("")
					.map((c) => c + c)
					.join("")
			: value;
	const num = parseInt(full, 16);
	if (!Number.isFinite(num) || full.length !== 6) {
		return { r: 184, g: 136, b: 88 }; // repli bois naturel
	}
	return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
};

export const rgbToHex = ({ r, g, b }: RGB): string =>
	"#" +
	[r, g, b]
		.map((v) =>
			Math.max(0, Math.min(255, Math.round(v)))
				.toString(16)
				.padStart(2, "0"),
		)
		.join("");

export const relativeLuminance = ({ r, g, b }: RGB): number =>
	(0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

/** Melange linéaire de deux couleurs. */
export const mix = (a: RGB, b: RGB, t: number): RGB => ({
	r: a.r + (b.r - a.r) * t,
	g: a.g + (b.g - a.g) * t,
	b: a.b + (b.b - a.b) * t,
});

/** Ajuste la luminance vers une cible en gardant la teinte. */
export const toLuminance = (color: RGB, target: number): RGB => {
	const current = relativeLuminance(color);
	const safeTarget = Math.max(0, Math.min(1, target));
	if (current <= 0.001) {
		return { r: 255 * safeTarget, g: 255 * safeTarget, b: 255 * safeTarget };
	}
	const factor = safeTarget / current;
	return {
		r: Math.min(255, Math.max(0, color.r * factor)),
		g: Math.min(255, Math.max(0, color.g * factor)),
		b: Math.min(255, Math.max(0, color.b * factor)),
	};
};

/** Desature vers le gris du bois (evite les parquets fluo illisibles). */
export const desaturate = (color: RGB, amount: number): RGB => {
	const gray = 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
	return mix(color, { r: gray, g: gray, b: gray }, amount);
};

export type ParquetPalette = {
	planks: number[];
	paintZone: number;
	centerCircle: number;
	lineBright: number;
	apron: number;
	textDark: number;
	homeColor: number;
	awayColor: number;
};

/**
 * Palette du parquet derivee des couleurs d'equipes.
 * `home` teinte le bois (equipe a domicile = hote), `away` colore les zones
 * peintes et la raquette adverse.
 */
export const deriveParquet = (
	homeHex: string,
	awayHex: string,
): ParquetPalette => {
	const home = hexToRgb(homeHex);
	const away = hexToRgb(awayHex);
	const woodBase = { r: 188, g: 138, b: 86 };
	// Bois naturel legerement teinte par l'equipe a domicile (jamais gris) :
	// la teinte reste chaude, la peinture porte la couleur d'equipe.
	const tinted = desaturate(mix(woodBase, home, 0.16), 0.12);
	const light = toLuminance(tinted, 0.68);
	const mid = toLuminance(
		mix(light, desaturate(mix(woodBase, home, 0.24), 0.18), 0.5),
		0.57,
	);
	const dark = toLuminance(mix(light, { r: 72, g: 44, b: 20 }, 0.24), 0.47);
	const paintBase = desaturate(mix(home, { r: 24, g: 24, b: 28 }, 0.25), 0.08);
	const paintTint = toLuminance(paintBase, 0.4);
	const toNum = ({ r, g, b }: RGB): number =>
		(Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
	return {
		planks: [toNum(light), toNum(mid), toNum(dark)],
		paintZone: toNum(paintTint),
		centerCircle: toNum(
			toLuminance(mix(paintTint, { r: 245, g: 240, b: 225 }, 0.22), 0.5),
		),
		// Marquage blanc casse (broadcast NBA) sur le parquet derive.
		lineBright: 0xf4f1e8,
		apron: toNum(toLuminance(mix(dark, home, 0.35), 0.26)),
		textDark: toNum(toLuminance(mix(dark, { r: 0, g: 0, b: 0 }, 0.55), 0.18)),
		homeColor: toNum(toLuminance(home, 0.5)),
		awayColor: toNum(toLuminance(away, 0.5)),
	};
};

/** Palette par defaut = reference image (parquet naturel, vert/bleu). */
export const DEFAULT_PARQUET = deriveParquet("#11725e", "#028aee");

/** Construit/redessine le calque parquet avec la palette donnee. */
export const buildParquet = (
	layer: Container,
	scale: number,
	palette: ParquetPalette,
	logoTexture?: Texture,
): void => {
	layer.removeChildren();
	const apron = new Graphics();
	// Pourtour large : remplit aussi les marges du canvas 16:9 (pas de barres noires).
	apron
		.rect(
			-60 * scale,
			-60 * scale,
			(COURT.length + 120) * scale,
			(COURT.width + 120) * scale,
		)
		.fill(palette.apron);
	const board = new Graphics();
	const plankCount = 22;
	const plankHeight = (COURT.width * scale) / plankCount;
	for (let i = 0; i < plankCount; i++) {
		board
			.rect(0, i * plankHeight, COURT.length * scale, plankHeight)
			.fill(palette.planks[i % 3]);
	}
	for (let i = 1; i < plankCount; i++) {
		board
			.rect(0, i * plankHeight - 0.5, COURT.length * scale, 1)
			.fill({ color: palette.textDark, alpha: 0.3 });
	}
	// Zones peintes (raquettes) colorees par l'equipe exterieure.
	const paint = new Graphics();
	for (const side of [0, 1] as const) {
		paint
			.rect(
				side === 0 ? 0 : COURT.length * scale - COURT.paintDepth * scale,
				(COURT.width * scale - COURT.paintWidth * scale) / 2,
				COURT.paintDepth * scale,
				COURT.paintWidth * scale,
			)
			.fill({ color: palette.paintZone, alpha: 0.72 });
	}
	const lines = new Graphics();
	const lineWidth = Math.max(1.5, scale * 0.06);
	lines
		.rect(0, 0, COURT.length * scale, COURT.width * scale)
		.stroke({ color: palette.lineBright, width: lineWidth });
	lines
		.moveTo((COURT.length * scale) / 2, 0)
		.lineTo((COURT.length * scale) / 2, COURT.width * scale)
		.stroke({ color: palette.lineBright, width: lineWidth });
	lines
		.circle(
			(COURT.length * scale) / 2,
			(COURT.width * scale) / 2,
			COURT.centerCircle * scale,
		)
		.fill({ color: palette.centerCircle, alpha: 0.3 })
		.stroke({ color: palette.lineBright, width: lineWidth });
	for (const side of [0, 1] as const) {
		// Marquage partage (metres monde) : mem geometrie que le renderer Canvas.
		const m = hoopMarkings(side, COURT);
		const px = (meters: number) => meters * scale;
		const cy = px(m.arc.cy);

		for (const corner of m.corners) {
			lines
				.moveTo(px(corner.fromX), px(corner.y))
				.lineTo(px(corner.toX), px(corner.y))
				.stroke({ color: palette.lineBright, width: lineWidth });
		}
		lines
			.arc(px(m.arc.cx), cy, px(m.arc.radius), m.arc.startAngle, m.arc.endAngle)
			.stroke({ color: palette.lineBright, width: lineWidth });
		lines
			.rect(px(m.paint.x), px(m.paint.y), px(m.paint.w), px(m.paint.h))
			.stroke({ color: palette.lineBright, width: lineWidth });
		lines
			.circle(px(m.freeThrowX), cy, px(1.8))
			.stroke({ color: palette.lineBright, width: lineWidth });
		lines
			.circle(px(m.hoopX), cy, px(RIM_RADIUS))
			.stroke({ color: palette.textDark, width: Math.max(2, scale * 0.09) });
		lines
			.moveTo(px(m.backboardX), cy - px(BACKBOARD_HALF))
			.lineTo(px(m.backboardX), cy + px(BACKBOARD_HALF))
			.stroke({ color: palette.textDark, width: Math.max(2, scale * 0.1) });
	}
	layer.addChild(apron, board, paint, lines);
	// Logo de l'equipe au rond central (parquet derive, ligues fictives).
	if (logoTexture) {
		const logo = new Sprite(logoTexture);
		const maxSide = Math.max(1, logoTexture.width, logoTexture.height);
		const target = COURT.centerCircle * scale * 1.5;
		logo.scale.set(target / maxSide);
		logo.anchor.set(0.5);
		logo.position.set((COURT.length * scale) / 2, (COURT.width * scale) / 2);
		logo.alpha = 0.9;
		layer.addChild(logo);
	}
};

/**
 * Parquet officiel NBA (texture 2026-27 de l'equipe a domicile) : le terrain
 * — bois, peinture, lignes, logos et textes — est la texture elle-meme,
 * etiree aux dimensions logiques exactes ; le pourtour est peint avec la
 * couleur d'apron relevee sur la bordure officielle. Aucun marquage
 * vectoriel n'est superpose (les lignes reelles sont deja dans l'image).
 */
export const buildParquetFromTexture = (
	layer: Container,
	scale: number,
	texture: Texture,
	apronHex: string,
): void => {
	const apron = new Graphics();
	apron
		.rect(
			-60 * scale,
			-60 * scale,
			(COURT.length + 120) * scale,
			(COURT.width + 120) * scale,
		)
		.fill(apronHex);
	const court = new Sprite(texture);
	court.x = 0;
	court.y = 0;
	court.width = COURT.length * scale;
	court.height = COURT.width * scale;
	layer.addChild(apron, court);
};
