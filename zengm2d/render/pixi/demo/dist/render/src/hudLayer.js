/**
 * HUD : bandeau de score, chronometre, shot clock, possession, fautes
 * d'equipe et dernier evenement (spec section 10.3).
 */
                                                             
                                                                 
                                                      
import { THEME } from "./theme.js";

                       
	                                                      
	                                                      
	                                       
	                    
	                     
  

export const formatClock = (seconds        )         => {
	const safe = Math.max(0, seconds);
	const minutes = Math.floor(safe / 60);
	const secs = Math.floor(safe % 60);
	return `${minutes}:${String(secs).padStart(2, "0")}`;
};

export const eventLabel = (event            )         => {
	const data = (event.data ?? {})                           ;
	switch (event.type) {
		case "MAKE":
			return data.shotType === "ft"
				? `Lancer franc reussi (#${event.playerId})`
				: `Panier ${data.value} pts (#${event.playerId})`;
		case "MISS":
			return `Tir manque (#${event.playerId})`;
		case "SHOT":
			return `Tir ${data.value} pts tente (#${event.playerId})`;
		case "BLOCK":
			return `Contre (#${event.playerId})`;
		case "REBOUND":
			return `${data.offensive === true ? "Rebond offensif" : "Rebond defensif"} (#${event.playerId})`;
		case "STEAL":
			return `Interception (#${event.playerId})`;
		case "TURNOVER":
			return `Perte de balle (${String(data.kind)})`;
		case "FOUL":
			return `Faute (${String(data.kind)}) (#${event.playerId})`;
		case "FREE_THROW":
			return `Lancer franc ${data.made === true ? "reussi" : "manque"} (#${event.playerId})`;
		case "SUBSTITUTION":
			return "Remplacement";
		case "INJURY":
			return `Blessure (#${event.playerId})`;
		case "PERIOD_START":
			return `Debut ${String(data.period)}e periode`;
		case "OVERTIME_START":
			return "Prolongation";
		case "PERIOD_END":
			return "Fin de periode";
		case "TIP_OFF":
			return "Entre-deux";
		case "POLICY_FALLBACK":
			return `Repli du modele (${String(data.reason)})`;
		case "FINAL":
			return "Fin du match";
		default:
			return event.type;
	}
};

export const drawHud = (
	ctx                   ,
	viewport                                         ,
	frame                 ,
	meta         ,
	events              ,
	status                                                                     ,
)       => {
	const panelWidth = Math.min(470, viewport.cssWidth - 24);
	const panelHeight = 74;
	const x = (viewport.cssWidth - panelWidth) / 2;
	const y = 12;

	ctx.save();
	ctx.globalAlpha = 1;

	// Bandeau
	ctx.fillStyle = THEME.hudPanel;
	ctx.fillRect(x, y, panelWidth, panelHeight);
	ctx.strokeStyle = "rgba(255,255,255,0.12)";
	ctx.lineWidth = 1;
	ctx.strokeRect(x, y, panelWidth, panelHeight);

	// Blocs equipes
	const blockWidth = 118;
	ctx.fillStyle = meta.home.color;
	ctx.fillRect(x, y, blockWidth, panelHeight);
	ctx.fillStyle = meta.away.color;
	ctx.fillRect(x + panelWidth - blockWidth, y, blockWidth, panelHeight);

	ctx.fillStyle = meta.home.dark;
	ctx.textAlign = "center";
	ctx.textBaseline = "middle";
	ctx.font = "700 20px system-ui, sans-serif";
	ctx.fillText(meta.home.abbrev, x + blockWidth / 2, y + 24);
	ctx.font = "700 30px system-ui, sans-serif";
	ctx.fillText(String(frame.score[0]), x + blockWidth / 2, y + 52);

	ctx.fillStyle = meta.away.dark;
	ctx.font = "700 20px system-ui, sans-serif";
	ctx.fillText(meta.away.abbrev, x + panelWidth - blockWidth / 2, y + 24);
	ctx.font = "700 30px system-ui, sans-serif";
	ctx.fillText(String(frame.score[1]), x + panelWidth - blockWidth / 2, y + 52);

	// Chrono et periode
	const centerX = x + panelWidth / 2;
	ctx.fillStyle = THEME.text;
	ctx.font = "700 30px system-ui, sans-serif";
	ctx.fillText(formatClock(frame.gameClock), centerX, y + 32);
	ctx.font = "600 14px system-ui, sans-serif";
	ctx.fillStyle = THEME.muted;
	ctx.fillText(meta.periodName(frame.period).toUpperCase(), centerX, y + 56);

	// Shot clock (a gauche du chrono)
	const shotClockX = centerX - 96;
	ctx.beginPath();
	ctx.arc(shotClockX, y + 34, 20, 0, Math.PI * 2);
	ctx.fillStyle = frame.shotClock <= 5 ? "#7a2b2b" : "rgba(255,255,255,0.08)";
	ctx.fill();
	ctx.strokeStyle = frame.shotClock <= 5 ? "#ff6b6b" : "rgba(255,255,255,0.25)";
	ctx.lineWidth = 2;
	ctx.stroke();
	ctx.fillStyle = frame.shotClock <= 5 ? "#ffd9d9" : THEME.text;
	ctx.font = "700 18px system-ui, sans-serif";
	ctx.fillText(String(Math.max(0, Math.ceil(frame.shotClock))), shotClockX, y + 36);

	// Possession
	const possessionX = centerX + 96;
	ctx.beginPath();
	ctx.arc(possessionX, y + 34, 12, 0, Math.PI * 2);
	ctx.fillStyle = frame.possession === 0 ? meta.home.color : frame.possession === 1 ? meta.away.color : "#333";
	ctx.fill();
	ctx.fillStyle = THEME.muted;
	ctx.font = "600 11px system-ui, sans-serif";
	ctx.fillText("BALLON", possessionX, y + 6);

	// Barre d'etat (fps, vitesse, modele)
	if (status) {
		ctx.textAlign = "left";
		ctx.fillStyle = THEME.muted;
		ctx.font = "600 12px system-ui, sans-serif";
		const parts = [
			`seed ${status.extra ?? ""}`.trim(),
			status.paused ? "PAUSE" : `x${status.speed ?? 1}`,
			`${status.fps ?? 0} fps`,
		].filter(Boolean);
		ctx.fillText(parts.join("   |   "), x + 8, y + panelHeight - 8);
		ctx.textAlign = "center";
	}

	// Bandeau d'evenements
	const lastEvents = events.slice(-3).reverse();
	const tickerHeight = 62;
	const tickerY = viewport.cssHeight - tickerHeight - 12;
	ctx.fillStyle = THEME.hudPanel;
	ctx.fillRect(x, tickerY, panelWidth, tickerHeight);
	ctx.strokeStyle = "rgba(255,255,255,0.12)";
	ctx.strokeRect(x, tickerY, panelWidth, tickerHeight);
	ctx.textAlign = "left";
	for (let i = 0; i < lastEvents.length; i++) {
		const event = lastEvents[i];
		ctx.fillStyle = i === 0 ? THEME.text : THEME.muted;
		ctx.font = `${i === 0 ? "600 14px" : "500 12px"} system-ui, sans-serif`;
		ctx.fillText(
			`${meta.periodName(event.period)} ${formatClock(event.clock)}  ${eventLabel(event)}`,
			x + 12,
			tickerY + 18 + i * 18,
		);
	}
	ctx.textAlign = "center";

	ctx.restore();
};
