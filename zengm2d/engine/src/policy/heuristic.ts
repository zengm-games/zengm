/**
 * Politique heuristique `heuristic-v1` (spec section 7.2).
 *
 * C'est aussi le mode de repli obligatoire : si le modele est absent ou si
 * l'inference echoue, le moteur doit continuer a produire un match credible.
 *
 * Principe (utilitariste, comme un vrai jeu) :
 *  1. on n'envisage que des tirs credibles (>= 20 % de reussite) ;
 *  2. le porteur compare l'esperance de points de son meilleur tir a celle du
 *     meilleur tir d'un partenaire demarque, en penalisant le risque de passe ;
 *  3. il ne tire que si l'esperance est bonne (>= 0.85 point par possession) ;
 *  4. sinon il fait circuler le ballon ou avance vers la zone visee ;
 *  5. en fin de possession (shot clock ou plan de rythme), il tire.
 */
import { distance } from "../court.ts";
import { ACTIONS } from "../features.ts";
import { shotMakeProbability, SHOT_VALUE, type ShotType } from "../shooting.ts";
import { ZONE_ATTACK_BONUS_M } from "../tacticConstraints.ts";
import type { ActionDecision, MatchPolicy, MoveIntent, PolicyView, PolicyPlayerView } from "./policy.ts";
import { computeMoveIntents } from "./movement.ts";

const CONTEST_DISTANCE = 2.3;

/** Pente de preference temporelle (synchronisee avec TUNING.shotTimePreferenceSlope). */
const SHOT_TIME_PREFERENCE_SLOPE = 0.072;

const actionIndex = (name: string): number => ACTIONS.indexOf(name);

const shotActionName = (shotType: ShotType): string => {
	if (shotType === "threePointer") {
		return "SHOOT_THREE";
	}
	if (shotType === "atRim" || shotType === "putBack" || shotType === "tipIn") {
		return "SHOOT_AT_RIM";
	}
	if (shotType === "lowPost") {
		return "SHOOT_LOW_POST";
	}
	return "SHOOT_MID_RANGE";
};

type ShotOption = { action: string; shotType: ShotType; score: number };

export const contestOnPlayer = (view: PolicyView, player: PolicyPlayerView): number => {
	let nearest = Infinity;
	for (const def of view.players) {
		if (!def.onCourt || def.team === player.team) {
			continue;
		}
		const d = Math.hypot(def.x - player.x, def.y - player.y);
		if (d < nearest) {
			nearest = d;
		}
	}
	return Math.max(0, Math.min(1, (CONTEST_DISTANCE - nearest) / 1.8));
};

export class HeuristicPolicy implements MatchPolicy {
	id = "heuristic-v1";
	version = "1.0.0";
	kind: "heuristic" | "neural" = "heuristic";

	move(view: PolicyView): MoveIntent[] {
		return computeMoveIntents(view);
	}

	decide(view: PolicyView): ActionDecision[] {
		const handler = view.players.find((p) => p.pid === view.handlerPid && p.onCourt);
		if (!handler) {
			return [{ pid: -1, action: "HOLD" }];
		}

		const dist = distance(handler, view.hoop);
		const options: ShotOption[] = [];
		const offer = (shotType: ShotType, feasible: boolean) => {
			if (!feasible) {
				return;
			}
			const name = shotActionName(shotType);
			if (view.actionMask[actionIndex(name)] !== 1) {
				return;
			}
			const p = shotMakeProbability(shotType, handler.attrs, dist, view.contest, view.cfg);
			if (p < 0.2) {
				return;
			}
			let score = p * SHOT_VALUE(shotType);
			if (shotType === "atRim" || shotType === "putBack" || shotType === "tipIn") {
				score += 0.12;
			}
			score += (view.shotQuality - 0.5) * 0.2;
			// Gestion du rythme : tirer tot coute cher, sauf occasion exceptionnelle
			// (contre-attaque). C'est ce qui produit des possessions de ~13 s.
			const remaining = view.plannedShotAt - view.possessionElapsed;
			if (remaining > 0) {
				score -= remaining * SHOT_TIME_PREFERENCE_SLOPE;
			}
			options.push({ action: name, shotType, score });
		};
		// J8 : tir privilegie dans une zone d'attaque dessinee.
		const zoneBonus = view.inAttackZoneBonus > 0 ? ZONE_ATTACK_BONUS_M : 0;
		offer("atRim", dist <= 3.2 + zoneBonus);
		offer("lowPost", dist > 1.2 && dist <= 4.8 + zoneBonus);
		offer("midRange", dist > 2.6 && dist <= view.cfg.threePointRadius + 0.6);
		offer("threePointer", dist >= view.cfg.threePointRadius - 0.4);

		options.sort((a, b) => b.score - a.score);
		const selfBest = options.length > 0 ? options[0] : null;

		// Meilleure option de passe (partenaire demarque, tireur credible).
		// Contraintes tactiques (J8) : passe privilegiee si un tracé existe.
		let forcedPassPid: number | null = null;
		if (view.tactic && view.tactic.passes.length > 0) {
			const offense = view.players.filter((candidate) => candidate.onCourt && candidate.team === handler.team && candidate.pid !== handler.pid);
			let bestPassStart = Infinity;
			for (const candidate of offense) {
				for (const pass of view.tactic.passes) {
					if (pass.team !== null && pass.team !== handler.team) {
						continue;
					}
					const distanceToStart = Math.hypot(candidate.x - pass.from.x, candidate.y - pass.from.y);
					if (distanceToStart < 3.5 && distanceToStart < bestPassStart) {
						bestPassStart = distanceToStart;
						forcedPassPid = candidate.pid;
					}
				}
			}
		}
		let passBest: { pid: number; score: number } | null = null;
		if (view.actionMask[actionIndex("PASS")] === 1) {
			for (const mate of view.players) {
				if (!mate.onCourt || mate.team !== handler.team || mate.pid === handler.pid) {
					continue;
				}
				const mateDist = distance(mate, view.hoop);
				const contest = contestOnPlayer(view, mate);
				const zone: ShotType =
					mateDist > view.cfg.threePointRadius ? "threePointer" : mateDist <= 3.2 ? "atRim" : "midRange";
				const p = shotMakeProbability(zone, mate.attrs, mateDist, contest, view.cfg);
				if (p < 0.2) {
					continue;
				}
				let score = p * SHOT_VALUE(zone) + (zone === "atRim" ? 0.12 : 0) + (1 - contest - 0.5) * 0.2;
				// Risque de passe : interception, perte de rythme.
				score -= 0.18;
				if (!passBest || score > passBest.score) {
					passBest = { pid: mate.pid, score };
				}
			}
		}

		const mustShoot = view.shotClock < 5;
		if (mustShoot && selfBest) {
			return [{ pid: handler.pid, action: selfBest.action, shotType: selfBest.shotType }];
		}
		// Une passe tactique forcee prime (elle provient du set dessine).
		if (forcedPassPid !== null) {
			return [{ pid: handler.pid, action: "PASS", targetPid: forcedPassPid }];
		}
		if (passBest && (!selfBest || passBest.score > selfBest.score + 0.2)) {
			return [{ pid: handler.pid, action: "PASS", targetPid: passBest.pid }];
		}
		// Seuil de tir realiste : un trois points doit valoir au moins 1.0 point
		// d'esperance, un deux points 0.82 (le tir interieur genere en plus des
		// fautes et des rebonds offensifs).
		const threshold = selfBest && selfBest.shotType === "threePointer" ? 1.0 : 0.82;
		if (selfBest && selfBest.score >= threshold) {
			return [{ pid: handler.pid, action: selfBest.action, shotType: selfBest.shotType }];
		}
		if (passBest && view.possessionElapsed < view.plannedShotAt - 3 && view.rng.bool(0.3)) {
			return [{ pid: handler.pid, action: "PASS", targetPid: passBest.pid }];
		}
		if (view.actionMask[actionIndex("DRIBBLE_TO")] === 1 || !mustShoot) {
			return [{ pid: handler.pid, action: "DRIBBLE_TO" }];
		}
		if (selfBest) {
			return [{ pid: handler.pid, action: selfBest.action, shotType: selfBest.shotType }];
		}
		return [{ pid: handler.pid, action: "HOLD" }];
	}
}

export const heuristicPolicy = new HeuristicPolicy();
