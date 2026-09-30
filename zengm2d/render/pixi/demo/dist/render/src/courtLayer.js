/** Terrain de basket 2D a l'echelle FIBA/NBA (spec section 3). */
import {
	HOOP_X_INSET,
	PAINT_DEPTH,
	PAINT_WIDTH,
	CENTER_CIRCLE_RADIUS,
} from "../../engine/src/court.js";
                                                                   
import { BACKBOARD_HALF, hoopMarkings, RIM_RADIUS } from "./courtLines.js";
                                                      
import {
	toScreenX,
	toScreenY,
	                    
	              
} from "./geometry.js";
import { THEME, TAU } from "./theme.js";

export const drawCourt = (
	ctx                   ,
	viewport          ,
	transform                ,
	cfg             ,
	highlight                        ,
)       => {
	ctx.save();
	ctx.fillStyle = THEME.background;
	ctx.fillRect(0, 0, viewport.cssWidth, viewport.cssHeight);

	const x0 = toScreenX(transform, 0);
	const y0 = toScreenY(transform, 0);
	const x1 = toScreenX(transform, cfg.courtLength);
	const y1 = toScreenY(transform, cfg.courtWidth);
	const width = x1 - x0;
	const height = y1 - y0;
	const s = transform.scale;

	// Sol
	ctx.fillStyle = THEME.court;
	ctx.fillRect(x0, y0, width, height);

	// Raquettes
	const paintHeight = PAINT_WIDTH * s;
	const paintDepth = PAINT_DEPTH * s;
	ctx.fillStyle = THEME.paint;
	ctx.fillRect(x0, y0 + (height - paintHeight) / 2, paintDepth, paintHeight);
	ctx.fillRect(
		x1 - paintDepth,
		y0 + (height - paintHeight) / 2,
		paintDepth,
		paintHeight,
	);

	// Cercle central
	ctx.beginPath();
	ctx.arc(x0 + width / 2, y0 + height / 2, CENTER_CIRCLE_RADIUS * s, 0, TAU);
	ctx.fillStyle = THEME.centerCircle;
	ctx.fill();

	// Lignes
	ctx.strokeStyle = THEME.lines;
	ctx.lineWidth = Math.max(1, s * 0.05);
	ctx.setLineDash([]);

	// Limites
	ctx.strokeRect(x0, y0, width, height);
	// Ligne mediane
	ctx.beginPath();
	ctx.moveTo(x0 + width / 2, y0);
	ctx.lineTo(x0 + width / 2, y1);
	ctx.stroke();

	for (const hoop of [0, 1]         ) {
		// Marquage partage (metres monde) : mem geometrie que le renderer PixiJS.
		const m = hoopMarkings(hoop, {
			length: cfg.courtLength,
			width: cfg.courtWidth,
			hoopInset: HOOP_X_INSET,
			threePointRadius: cfg.threePointRadius,
			paintDepth: PAINT_DEPTH,
			paintWidth: PAINT_WIDTH,
		});
		const hx = toScreenX(transform, m.hoopX);
		const hy = toScreenY(transform, m.arc.cy);

		// Raquette (contour)
		ctx.strokeRect(
			toScreenX(transform, m.paint.x),
			toScreenY(transform, m.paint.y),
			m.paint.w * s,
			m.paint.h * s,
		);

		// Cercle des lancers francs
		ctx.beginPath();
		ctx.arc(toScreenX(transform, m.freeThrowX), hy, 1.8 * s, 0, TAU);
		ctx.stroke();

		// Arc a 3 points : corners horizontaux + portion circulaire bombant
		// vers le milieu du terrain.
		ctx.beginPath();
		for (const corner of m.corners) {
			ctx.moveTo(
				toScreenX(transform, corner.fromX),
				toScreenY(transform, corner.y),
			);
			ctx.lineTo(
				toScreenX(transform, corner.toX),
				toScreenY(transform, corner.y),
			);
		}
		ctx.arc(hx, hy, m.arc.radius * s, m.arc.startAngle, m.arc.endAngle, false);
		ctx.stroke();

		// Cercle du panier
		ctx.beginPath();
		ctx.arc(hx, hy, RIM_RADIUS * s, 0, TAU);
		ctx.strokeStyle =
			hoop === highlight?.attackHoop ? THEME.possession : THEME.lines;
		ctx.stroke();
		ctx.strokeStyle = THEME.lines;

		// Panneau (entre l'arceau et la ligne de fond)
		ctx.beginPath();
		ctx.moveTo(
			toScreenX(transform, m.backboardX),
			toScreenY(transform, m.arc.cy - BACKBOARD_HALF),
		);
		ctx.lineTo(
			toScreenX(transform, m.backboardX),
			toScreenY(transform, m.arc.cy + BACKBOARD_HALF),
		);
		ctx.stroke();
	}

	// Bord du terrain
	ctx.strokeStyle = THEME.courtEdge;
	ctx.lineWidth = Math.max(2, s * 0.12);
	ctx.strokeRect(x0 - 2, y0 - 2, width + 4, height + 4);

	ctx.restore();
};
