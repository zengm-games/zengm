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
import { distance } from "../court.js";
import { ACTIONS, PASS_SLOT_COUNT } from "../features.js";
import { shotMakeProbability, SHOT_VALUE,               } from "../shooting.js";
import { ZONE_ATTACK_BONUS_M } from "../tacticConstraints.js";
import { passMarginFactor } from "../tactics.js";
             
	               
	            
	           
	           
	                 
                     
import { passTargets } from "./policy.js";
import { computeMoveIntents } from "./movement.js";

const CONTEST_DISTANCE = 2.3;

/** Pente de preference temporelle (synchronisee avec TUNING.shotTimePreferenceSlope). */
const SHOT_TIME_PREFERENCE_SLOPE = 0.088;

const actionIndex = (name        )         => ACTIONS.indexOf(name);

/** Distance d'un point au segment [a,b] : lecture du couloir de passe. */
const distanceToSegment = (
	px        ,
	py        ,
	ax        ,
	ay        ,
	bx        ,
	by        ,
)         => {
	const abx = bx - ax;
	const aby = by - ay;
	const len2 = abx * abx + aby * aby || 1;
	const t = Math.max(
		0,
		Math.min(1, ((px - ax) * abx + (py - ay) * aby) / len2),
	);
	return Math.hypot(px - (ax + abx * t), py - (ay + aby * t));
};

/** Meilleur defenseur dans le couloir passeur -> receveur (0 = libre). */
const laneContest = (
	view            ,
	handler                  ,
	mate                  ,
)         => {
	let nearest = Infinity;
	for (const def of view.players) {
		if (!def.onCourt || def.team === handler.team) {
			continue;
		}
		nearest = Math.min(
			nearest,
			distanceToSegment(
				def.x,
				def.y,
				handler.x,
				handler.y,
				mate.x,
				mate.y,
			),
		);
	}
	if (!Number.isFinite(nearest)) {
		return 0;
	}
	return Math.max(0, Math.min(1, (2.0 - nearest) / 2.0));
};

/** Vrai si au moins un slot de passe est ouvert dans le masque (schema v3). */
const anyPassSlotOpen = (view            )          => {
	for (let slot = 0; slot < PASS_SLOT_COUNT; slot++) {
		if (view.actionMask[actionIndex(`PASS_TO_${slot}`)] === 1) {
			return true;
		}
	}
	return false;
};

/**
 * Decision de passe indexee par slot : l'action `PASS_TO_<k>` designe le k-ieme
 * coequipier de `passTargets` ; `targetPid` reste fourni pour l'execution (le
 * moteur resout le destinataire sur le pid, pas sur le slot).
 */
const passDecision = (
	view            ,
	handler                  ,
	targetPid        ,
)                 => {
	const targets = passTargets(view.players, handler.team, handler.pid);
	const slot = targets.indexOf(targetPid);
	return {
		pid: handler.pid,
		action: `PASS_TO_${slot >= 0 ? slot : 0}`,
		targetPid,
	};
};

const shotActionName = (shotType          )         => {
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

                                                                        

export const contestOnPlayer = (
	view            ,
	player                  ,
)         => {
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

export class HeuristicPolicy                        {
	id = "heuristic-v1";
	version = "1.0.0";
	kind                         = "heuristic";

	move(view            )               {
		return computeMoveIntents(view);
	}

	decide(view            )                   {
		const handler = view.players.find(
			(p) => p.pid === view.handlerPid && p.onCourt,
		);
		if (!handler) {
			return [{ pid: -1, action: "HOLD" }];
		}

		const dist = distance(handler, view.hoop);
		const fastBreak = view.transition?.fastBreak === true;
		const options               = [];
		const offer = (shotType          , feasible         ) => {
			if (!feasible) {
				return;
			}
			const name = shotActionName(shotType);
			if (view.actionMask[actionIndex(name)] !== 1) {
				return;
			}
			const p = shotMakeProbability(
				shotType,
				handler.attrs,
				dist,
				view.contest,
				handler.stamina,
				view.cfg,
			);
			if (p < 0.2) {
				return;
			}
			let score = p * SHOT_VALUE(shotType);
			if (
				shotType === "atRim" ||
				shotType === "putBack" ||
				shotType === "tipIn"
			) {
				score += 0.12;
			}
			score += (view.shotQuality - 0.5) * 0.2;
			// Gestion du rythme : tirer tot coute cher, sauf en contre-attaque.
			// C'est ce qui produit des possessions de ~13 s en attaque placee.
			const remaining = view.plannedShotAt - view.possessionElapsed;
			if (fastBreak) {
				// Le contre-attaqueur ne paie pas l'attente du plan : il finit au
				// cercle si le tir est ouvert.
				if (
					shotType === "atRim" ||
					shotType === "putBack" ||
					shotType === "tipIn"
				) {
					score += 0.12;
				}
			} else if (remaining > 0) {
				score -= remaining * SHOT_TIME_PREFERENCE_SLOPE;
			}
			options.push({ action: name, shotType, score });
		};
		// J8 : tir privilegie dans une zone d'attaque dessinee.
		const zoneBonus = view.inAttackZoneBonus > 0 ? ZONE_ATTACK_BONUS_M : 0;
		offer("atRim", dist <= 3.2 + zoneBonus);
		offer("lowPost", dist > 1.2 && dist <= 4.8 + zoneBonus);
		offer("midRange", dist > 2.6 && dist <= view.cfg.threePointRadius + 0.6);
		// En contre-attaque nette on attaque le cercle : pas de trois points
		// hâtif qui transformait chaque rebond en pluie de tirs exterieurs.
		offer(
			"threePointer",
			!fastBreak && dist >= view.cfg.threePointRadius - 0.4,
		);

		options.sort((a, b) => b.score - a.score);
		const selfBest = options.length > 0 ? options[0] : null;

		// Meilleure option de passe (partenaire demarque, tireur credible).
		// Contraintes tactiques (J8) : passe privilegiee si un tracé existe.
		let forcedPassPid                = null;
		if (view.tactic && view.tactic.passes.length > 0) {
			const offense = view.players.filter(
				(candidate) =>
					candidate.onCourt &&
					candidate.team === handler.team &&
					candidate.pid !== handler.pid,
			);
			let bestPassStart = Infinity;
			for (const candidate of offense) {
				for (const pass of view.tactic.passes) {
					if (pass.team !== null && pass.team !== handler.team) {
						continue;
					}
					const distanceToStart = Math.hypot(
						candidate.x - pass.from.x,
						candidate.y - pass.from.y,
					);
					if (distanceToStart < 3.5 && distanceToStart < bestPassStart) {
						bestPassStart = distanceToStart;
						forcedPassPid = candidate.pid;
					}
				}
			}
		}
		let passBest                                        = null;
		if (anyPassSlotOpen(view)) {
			for (const mate of view.players) {
				if (
					!mate.onCourt ||
					mate.team !== handler.team ||
					mate.pid === handler.pid
				) {
					continue;
				}
				const mateDist = distance(mate, view.hoop);
				// En contre-attaque nette, on ne passe qu'a un coequipier qui
				// avance : une passe vers un traînant est interdite.
				if (fastBreak && mateDist > dist - 0.5) {
					continue;
				}
				const contest = contestOnPlayer(view, mate);
				const zone           =
					mateDist > view.cfg.threePointRadius
						? "threePointer"
						: mateDist <= 3.2
							? "atRim"
							: "midRange";
				const p = shotMakeProbability(
					zone,
					mate.attrs,
					mateDist,
					contest,
					mate.stamina,
					view.cfg,
				);
				if (p < 0.2) {
					continue;
				}
				let score =
					p * SHOT_VALUE(zone) +
					(zone === "atRim" ? 0.12 : 0) +
					(1 - contest - 0.5) * 0.2;
				// Risque de passe : interception, perte de rythme. Il croit avec la
				// circulation deja jouee (0,18 + 0,18/passe) : sans cela, un coequipier
				// demarque bat systematiquement le porteur presse et la balle tourne
				// jusqu'au cap (4,3 passes/possession mesurees, mur au cap).
				score -= 0.18 + 0.18 * view.passCount;
				// En contre-attaque, la progression vers le panier et le couloir
				// pesent : une passe en avant vers un homme demarque vaut mieux
				// qu'une passe traverse. En attaque placee, le bareme reste celui
				// calibre (pas de derive des stats de ligue).
				if (fastBreak) {
					score += Math.max(-0.45, Math.min(0.15, (dist - mateDist) * 0.03));
					score -= Math.max(0, distance(handler, mate) - 5.5) * 0.02;
					score -= laneContest(view, handler, mate) * 0.18;
				}
				if (!passBest || score > passBest.score) {
					passBest = { pid: mate.pid, score };
				}
			}
		}

		const mustShoot = view.shotClock < 5;
		if (mustShoot && selfBest) {
			return [
				{
					pid: handler.pid,
					action: selfBest.action,
					shotType: selfBest.shotType,
				},
			];
		}
		// Une passe tactique forcee prime (elle provient du set dessine), sauf
		// si elle envoie la balle en arriere en pleine contre-attaque.
		if (forcedPassPid !== null) {
			const forcedMate = view.players.find((p) => p.pid === forcedPassPid);
			const forcedBackward = forcedMate
				? distance(forcedMate, view.hoop) > dist - 0.5
				: true;
			if (!fastBreak || !forcedBackward) {
				return [passDecision(view, handler, forcedPassPid)];
			}
		}
		// Marge 0,1 (etait 0,2 + penalite de risque 0,18) : la circulation de balle
		// est le moteur visible d'un systeme offensif — mesuré : cap 2 passes =
		// 1,81 passe/possession, le porteur fixe son spot puis tire.
		// Tactique `ballMovement` (moteur 1.18.0) : 50 -> marge 0.2 exactement ;
		// plus haut = seuil plus bas (plus de circulation), plus bas = seuil monte.
		const passMargin =
			0.2 *
			(2 -
				passMarginFactor(
					view.ballMovement === undefined ? 50 : view.ballMovement,
				));
		if (passBest && (!selfBest || passBest.score > selfBest.score + passMargin)) {
			return [passDecision(view, handler, passBest.pid)];
		}
		// Seuil de tir realiste : un trois points doit valoir au moins 1.0 point
		// d'esperance, un deux points 0.82 (le tir interieur genere en plus des
		// fautes et des rebonds offensifs).
		const threshold =
			selfBest && selfBest.shotType === "threePointer" ? 1.0 : 0.82;
		if (selfBest && selfBest.score >= threshold) {
			return [
				{
					pid: handler.pid,
					action: selfBest.action,
					shotType: selfBest.shotType,
				},
			];
		}
		// Circulation : meme sans avantage net, faire tourner le ballon deplace
		// la defense (0,15, recale : a 0,45 chaque possession montait au cap).
		if (
			!fastBreak &&
			passBest &&
			view.possessionElapsed < view.plannedShotAt - 3 &&
			view.rng.bool(0.15)
		) {
			return [passDecision(view, handler, passBest.pid)];
		}
		if (view.actionMask[actionIndex("DRIBBLE_TO")] === 1 || !mustShoot) {
			return [{ pid: handler.pid, action: "DRIBBLE_TO" }];
		}
		if (selfBest) {
			return [
				{
					pid: handler.pid,
					action: selfBest.action,
					shotType: selfBest.shotType,
				},
			];
		}
		return [{ pid: handler.pid, action: "HOLD" }];
	}
}

export const heuristicPolicy = new HeuristicPolicy();
