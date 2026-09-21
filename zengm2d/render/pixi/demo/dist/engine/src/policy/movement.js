/**
 * Mouvement collectif (spacing attaque, defense individuelle).
 * Partie commune aux politiques : le modele entraine porte la decision discrete,
 * le mouvement reste deterministe et lisible (choix documente, spec J4).
 */
import { clampPosition } from "../court.js";
                                                          

const clampToCourt = (x        , y        , view            )                           =>
	clampPosition(x, y, view.cfg);

/** Oscillation deterministe et douce : rend le mouvement credible sans RNG. */
const jitter = (tick        , pid        , phase        )         =>
	Math.sin((tick + pid * 17 + phase * 31) * 0.019) * 0.45;

export const computeMoveIntents = (view            )               => {
	const intents               = [];
	const offense = view.possession;

	for (const p of view.players) {
		if (!p.onCourt) {
			continue;
		}

		if (p.team === offense) {
			const spot = view.spotAssignments[p.pid];
			const isHandler = p.pid === view.handlerPid;
			const target = spot ?? { x: p.x, y: p.y };
			// Le porteur bouge plus vite quand le shot clock s'epuise.
			const urgency = view.shotClock < 6 ? 1.35 : 1;
			const jx = isHandler ? jitter(view.tick, p.pid, 0) * 0.7 * urgency : jitter(view.tick, p.pid, 0);
			const jy = isHandler ? jitter(view.tick, p.pid, 1) * 0.7 * urgency : jitter(view.tick, p.pid, 1);
			const c = clampToCourt(target.x + jx, target.y + jy, view);
			intents.push({
				pid: p.pid,
				x: c.x,
				y: c.y,
				state: isHandler ? "HANDLER" : p.assignedManPid === null ? "SPOT" : "SPOT",
			});
		} else {
			const man = p.assignedManPid;
			const manPlayer = man === null ? null : view.players.find((q) => q.pid === man) ?? null;
			if (!manPlayer) {
				const c = clampToCourt((p.x + view.ownHoop.x) / 2, (p.y + view.ownHoop.y) / 2, view);
				intents.push({ pid: p.pid, x: c.x, y: c.y, state: "HELP" });
				continue;
			}
			// Position defensive : entre son homme et son propre panier.
			const dx = view.ownHoop.x - manPlayer.x;
			const dy = view.ownHoop.y - manPlayer.y;
			const len = Math.hypot(dx, dy) || 1;
			const guardingHandler = manPlayer.pid === view.handlerPid;
			const depth = guardingHandler ? (view.contest > 0.5 ? 0.9 : 1.2) : 1.6;
			const tx = manPlayer.x + (dx / len) * depth;
			const ty = manPlayer.y + (dy / len) * depth;
			const c = clampToCourt(tx, ty, view);
			intents.push({
				pid: p.pid,
				x: c.x,
				y: c.y,
				state: guardingHandler ? "CONTEST" : "DENY",
			});
		}
	}

	return intents;
};
