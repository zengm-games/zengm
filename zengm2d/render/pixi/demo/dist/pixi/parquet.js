/**
 * Parquet dynamique : les teintes du bois, des zones peintes et des accents
 * sont derivees des couleurs des equipes (domicile = hote du terrain).
 *
 * Contrainte de lisibilite (spec) : quelle que soit la couleur (y compris
 * sombre), le marquage jaune, les pions et les textes restent lisibles —
 * la teinte du bois est eclaircie/assombie vers une fourchette de luminance
 * [0.55, 0.78] et desatiree vers le bois naturel.
 */
import { Container, Graphics } from "pixi.js";
import { COURT } from "./courtTheme.js";
import { REF_THEME } from "./theme.js";

                                                      

export const hexToRgb = (hex        )      => {
	const value = hex.replace("#", "").trim();
	const full = value.length === 3 ? value.split("").map((c) => c + c).join("") : value;
	const num = parseInt(full, 16);
	if (!Number.isFinite(num) || full.length !== 6) {
		return { r: 184, g: 136, b: 88 }; // repli bois naturel
	}
	return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
};

export const rgbToHex = ({ r, g, b }     )         =>
	"#" + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");

export const relativeLuminance = ({ r, g, b }     )         =>
	(0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

/** Melange linéaire de deux couleurs. */
export const mix = (a     , b     , t        )      => ({
	r: a.r + (b.r - a.r) * t,
	g: a.g + (b.g - a.g) * t,
	b: a.b + (b.b - a.b) * t,
});

/** Ajuste la luminance vers une cible en gardant la teinte. */
export const toLuminance = (color     , target        )      => {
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
export const desaturate = (color     , amount        )      => {
	const gray = 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
	return mix(color, { r: gray, g: gray, b: gray }, amount);
};

                              
	                 
	                  
	                     
	                   
	              
	                 
	                  
	                  
  

/**
 * Palette du parquet derivee des couleurs d'equipes.
 * `home` teinte le bois (equipe a domicile = hote), `away` colore les zones
 * peintes et la raquette adverse.
 */
export const deriveParquet = (homeHex        , awayHex        )                 => {
	const home = hexToRgb(homeHex);
	const away = hexToRgb(awayHex);
	const woodBase = { r: 184, g: 136, b: 88 };
	const tinted = desaturate(mix(woodBase, home, 0.42), 0.35);
	const light = toLuminance(tinted, 0.62);
	const mid = toLuminance(mix(light, desaturate(mix(woodBase, home, 0.55), 0.3), 0.5), 0.55);
	const dark = toLuminance(mix(light, { r: 60, g: 40, b: 20 }, 0.25), 0.46);
	const paintTint = desaturate(mix(mid, away, 0.5), 0.25);
	const toNum = ({ r, g, b }     )         => (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
	return {
		planks: [toNum(light), toNum(mid), toNum(dark)],
		paintZone: toNum(toLuminance(paintTint, 0.5)),
		centerCircle: toNum(toLuminance(mix(paintTint, { r: 248, g: 248, b: 8 }, 0.18), 0.58)),
		lineBright: REF_THEME.lineBright,
		apron: toNum(toLuminance(mix(dark, { r: 20, g: 16, b: 12 }, 0.5), 0.3)),
		textDark: toNum(toLuminance(mix(dark, { r: 0, g: 0, b: 0 }, 0.55), 0.18)),
		homeColor: toNum(toLuminance(home, 0.5)),
		awayColor: toNum(toLuminance(away, 0.5)),
	};
};

/** Palette par defaut = reference image (parquet naturel, vert/bleu). */
export const DEFAULT_PARQUET = deriveParquet("#11725e", "#028aee");

/** Construit/redessine le calque parquet avec la palette donnee. */
export const buildParquet = (layer           , scale        , palette                )       => {
	layer.removeChildren();
	const apron = new Graphics();
	apron.rect(-scale, -scale, (COURT.length + 2) * scale, (COURT.width + 2) * scale).fill(palette.apron);
	const board = new Graphics();
	const plankCount = 22;
	const plankHeight = (COURT.width * scale) / plankCount;
	for (let i = 0; i < plankCount; i++) {
		board.rect(0, i * plankHeight, COURT.length * scale, plankHeight).fill(palette.planks[i % 3]);
	}
	for (let i = 1; i < plankCount; i++) {
		board.rect(0, i * plankHeight - 0.5, COURT.length * scale, 1).fill({ color: palette.textDark, alpha: 0.3 });
	}
	// Zones peintes (raquettes) colorees par l'equipe exterieure.
	const paint = new Graphics();
	for (const side of [0, 1]         ) {
		paint.rect(
			side === 0 ? 0 : COURT.length * scale - COURT.paintDepth * scale,
			(COURT.width * scale - COURT.paintWidth * scale) / 2,
			COURT.paintDepth * scale,
			COURT.paintWidth * scale,
		).fill({ color: palette.paintZone, alpha: 0.55 });
	}
	const lines = new Graphics();
	const lineWidth = Math.max(1.5, scale * 0.06);
	lines.rect(0, 0, COURT.length * scale, COURT.width * scale).stroke({ color: palette.lineBright, width: lineWidth });
	lines.moveTo((COURT.length * scale) / 2, 0).lineTo((COURT.length * scale) / 2, COURT.width * scale)
		.stroke({ color: palette.lineBright, width: lineWidth });
	lines.circle((COURT.length * scale) / 2, (COURT.width * scale) / 2, COURT.centerCircle * scale)
		.fill({ color: palette.centerCircle, alpha: 0.3 })
		.stroke({ color: palette.lineBright, width: lineWidth });
	for (const side of [0, 1]         ) {
		const direction = side === 0 ? 1 : -1;
		const baseX = side === 0 ? 0 : COURT.length * scale;
		const hoopX = side === 0 ? COURT.hoopInset * scale : (COURT.length - COURT.hoopInset) * scale;
		const yMid = (COURT.width * scale) / 2;
		const radius = COURT.threePointRadius * scale;
		const angle = Math.asin(Math.min(1, (COURT.paintWidth * scale / 2) / radius));
		lines.arc(hoopX, yMid, radius, direction > 0 ? Math.PI - angle : -angle, direction > 0 ? Math.PI + angle : angle)
			.stroke({ color: palette.lineBright, width: lineWidth });
		const straightX = hoopX + Math.cos(direction > 0 ? Math.PI - angle : angle) * radius;
		const straightY = yMid + Math.sin(direction > 0 ? Math.PI - angle : angle) * radius;
		lines.moveTo(side === 0 ? 0 : baseX, straightY).lineTo(straightX, straightY)
			.stroke({ color: palette.lineBright, width: lineWidth });
		lines.moveTo(side === 0 ? 0 : baseX, 2 * yMid - straightY).lineTo(straightX, 2 * yMid - straightY)
			.stroke({ color: palette.lineBright, width: lineWidth });
		lines.rect(
			side === 0 ? 0 : baseX - COURT.paintDepth * scale,
			yMid - (COURT.paintWidth * scale) / 2,
			COURT.paintDepth * scale,
			COURT.paintWidth * scale,
		).stroke({ color: palette.lineBright, width: lineWidth });
		lines.circle(hoopX + direction * (COURT.paintDepth - COURT.hoopInset) * scale, yMid, 1.8 * scale)
			.stroke({ color: palette.lineBright, width: lineWidth });
		lines.circle(hoopX, yMid, 0.23 * scale).stroke({ color: palette.textDark, width: Math.max(2, scale * 0.09) });
		lines.moveTo(hoopX - direction * 0.35 * scale, yMid - 0.9 * scale)
			.lineTo(hoopX - direction * 0.35 * scale, yMid + 0.9 * scale)
			.stroke({ color: palette.textDark, width: Math.max(2, scale * 0.1) });
	}
	layer.addChild(apron, board, paint, lines);
};
