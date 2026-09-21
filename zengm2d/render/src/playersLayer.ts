/** Joueurs 2D : disques d'equipe, numero de maillot, etat defensif. */
import type { TrajectoryFrame } from "../../engine/src/types.ts";
import type { CanvasContextLike } from "./context.ts";
import { toScreenX, toScreenY, type CourtTransform } from "./geometry.ts";
import { THEME, TAU } from "./theme.ts";

export type TeamStyle = { color: string; dark: string };

export const drawPlayers = (
	ctx: CanvasContextLike,
	transform: CourtTransform,
	frame: TrajectoryFrame,
	styles: [TeamStyle, TeamStyle],
	options?: { showNumbers?: boolean; highlightPossession?: boolean },
): void => {
	const showNumbers = options?.showNumbers ?? true;
	const radius = Math.max(4, transform.scale * 0.5);
	const s = transform.scale;

	for (const player of frame.players) {
		const sx = toScreenX(transform, player.x);
		const sy = toScreenY(transform, player.y);
		const style = styles[player.team];
		ctx.save();

		// Ombre au sol (marque la position reelle en metres)
		ctx.globalAlpha = 0.35;
		ctx.beginPath();
		ctx.ellipse(sx, sy, radius * 0.95, radius * 0.5, 0, 0, TAU);
		ctx.fillStyle = THEME.shadow;
		ctx.fill();
		ctx.globalAlpha = 1;

		// Corps
		ctx.beginPath();
		ctx.arc(sx, sy, radius, 0, TAU);
		ctx.fillStyle = style.color;
		ctx.fill();
		ctx.lineWidth = Math.max(1, s * 0.06);
		ctx.strokeStyle = style.dark;
		ctx.stroke();

		// Anneau d'etat : contestation / porteur du ballon
		const state = player.state ?? "";
		if (state === "HANDLER") {
			ctx.beginPath();
			ctx.arc(sx, sy, radius * 1.35, 0, TAU);
			ctx.strokeStyle = THEME.possession;
			ctx.lineWidth = Math.max(1.4, s * 0.08);
			ctx.stroke();
		} else if (state === "CONTEST") {
			ctx.beginPath();
			ctx.arc(sx, sy, radius * 1.2, 0, TAU);
			ctx.strokeStyle = "rgba(255,255,255,0.35)";
			ctx.lineWidth = Math.max(1, s * 0.05);
			ctx.stroke();
		}

		if (showNumbers) {
			ctx.fillStyle = style.dark;
			ctx.font = `600 ${Math.max(6, Math.round(radius * 0.95))}px system-ui, sans-serif`;
			ctx.textAlign = "center";
			ctx.textBaseline = "middle";
			ctx.fillText(String(player.jersey), sx, sy + radius * 0.06);
		}

		ctx.restore();
	}
};
