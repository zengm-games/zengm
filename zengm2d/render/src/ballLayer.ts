/** Ballon 2D avec altitude (x, y, z) et trainee de trajectoire. */
import type { TrajectoryFrame } from "../../engine/src/types.ts";
import type { CanvasContextLike } from "./context.ts";
import { toScreenX, toScreenY, type CourtTransform } from "./geometry.ts";
import { THEME, TAU } from "./theme.ts";

export type TrailPoint = { x: number; y: number; z: number };

export const drawBall = (
	ctx: CanvasContextLike,
	transform: CourtTransform,
	frame: TrajectoryFrame,
	trail?: TrailPoint[],
	/**
	 * Ballon porte : position calculee par la pose (main du porteur + dribble).
	 * Le moteur place le ballon au centre du porteur, ce qui le dessinerait sous
	 * le maillot. Absente ou ballon libre : on suit la balistique du moteur.
	 */
	held?: { x: number; y: number; z: number },
): void => {
	const s = transform.scale;
	const world = held ?? frame.ball;
	const sx = toScreenX(transform, world.x);
	const sy = toScreenY(transform, world.y);
	const altitude = Math.max(0, world.z);
	const visualLift = altitude * s;
	const radius = Math.max(2.5, s * 0.16);

	ctx.save();

	// Trainee : uniquement quand le ballon est en vol.
	if (trail && trail.length > 1) {
		ctx.beginPath();
		for (let i = 0; i < trail.length; i++) {
			const px = toScreenX(transform, trail[i].x);
			const py = toScreenY(transform, trail[i].y) - trail[i].z * s;
			if (i === 0) {
				ctx.moveTo(px, py);
			} else {
				ctx.lineTo(px, py);
			}
		}
		ctx.strokeStyle = "rgba(232, 115, 74, 0.45)";
		ctx.lineWidth = Math.max(1, s * 0.08);
		ctx.setLineDash([]);
		ctx.stroke();
	}

	// Ombre au sol : plus le ballon est haut, plus l'ombre est diffuse.
	const shadowScale = 1 + altitude * 0.35;
	ctx.globalAlpha = Math.max(0.08, 0.42 - altitude * 0.06);
	ctx.beginPath();
	ctx.ellipse(
		sx,
		sy,
		radius * shadowScale,
		radius * shadowScale * 0.5,
		0,
		0,
		TAU,
	);
	ctx.fillStyle = THEME.shadow;
	ctx.fill();
	ctx.globalAlpha = 1;

	// Ballon (position visuelle decalee par l'altitude)
	const bx = sx;
	const by = sy - visualLift;
	ctx.beginPath();
	ctx.arc(bx, by, radius, 0, TAU);
	ctx.fillStyle = THEME.ball;
	ctx.fill();
	ctx.lineWidth = Math.max(1, s * 0.04);
	ctx.strokeStyle = THEME.ballEdge;
	ctx.stroke();

	// Couture du ballon
	ctx.beginPath();
	ctx.moveTo(bx - radius, by);
	ctx.lineTo(bx + radius, by);
	ctx.strokeStyle = THEME.ballEdge;
	ctx.globalAlpha = 0.6;
	ctx.stroke();
	ctx.globalAlpha = 1;

	ctx.restore();
};
