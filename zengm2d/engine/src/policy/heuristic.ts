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
import { ACTIONS, PASS_SLOT_COUNT } from "../features.ts";
import { shotMakeProbability, SHOT_VALUE, type ShotType } from "../shooting.ts";
import { ZONE_ATTACK_BONUS_M } from "../tacticConstraints.ts";
import { passMarginFactor } from "../tactics.ts";
import type {
	ActionDecision,
	MatchPolicy,
	MoveIntent,
	PolicyView,
	PolicyPlayerView,
} from "./policy.ts";
import { passTargets } from "./policy.ts";
import { computeMoveIntents, screenCoordination } from "./movement.ts";
import { spaceOf } from "./space.ts";

const CONTEST_DISTANCE = 2.3;

/** Pente de preference temporelle (synchronisee avec TUNING.shotTimePreferenceSlope). */
const SHOT_TIME_PREFERENCE_SLOPE = 0.088;

const actionIndex = (name: string): number => ACTIONS.indexOf(name);

/** Distance d'un point au segment [a,b] : lecture du couloir de passe. */
const distanceToSegment = (
	px: number,
	py: number,
	ax: number,
	ay: number,
	bx: number,
	by: number,
): number => {
	const abx = bx - ax;
	const aby = by - ay;
	const len2 = abx * abx + aby * aby || 1;
	const t = Math.max(
		0,
		Math.min(1, ((px - ax) * abx + (py - ay) * aby) / len2),
	);
	return Math.hypot(px - (ax + abx * t), py - (ay + aby * t));
};

/**
 * Meilleur defenseur dans le couloir passeur -> receveur (0 = libre).
 *
 * Seuls les defenseurs situes ENTRE les deux comptent : le defenseur au
 * contact du passeur (conteste le ballon, pas la trajectoire) et celui qui
 * garde le receveur (deja compte par `contestOnPlayer`) sont exclus du couloir.
 */
const LANE_IGNORE_START_M = 1.2;
const LANE_IGNORE_END_M = 1.0;
const laneContest = (
	view: PolicyView,
	handler: PolicyPlayerView,
	mate: PolicyPlayerView,
): number => {
	const abx = mate.x - handler.x;
	const aby = mate.y - handler.y;
	const len = Math.hypot(abx, aby) || 1;
	let nearest = Infinity;
	for (const def of view.players) {
		if (!def.onCourt || def.team === handler.team) {
			continue;
		}
		const along = ((def.x - handler.x) * abx + (def.y - handler.y) * aby) / len;
		if (along <= LANE_IGNORE_START_M || along >= len - LANE_IGNORE_END_M) {
			continue;
		}
		nearest = Math.min(
			nearest,
			distanceToSegment(def.x, def.y, handler.x, handler.y, mate.x, mate.y),
		);
	}
	if (!Number.isFinite(nearest)) {
		return 0;
	}
	return Math.max(0, Math.min(1, (2.0 - nearest) / 2.0));
};

/** Vrai si au moins un slot de passe est ouvert dans le masque (schema v3). */
const anyPassSlotOpen = (view: PolicyView): boolean => {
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
	view: PolicyView,
	handler: PolicyPlayerView,
	targetPid: number,
): ActionDecision => {
	const targets = passTargets(view.players, handler.team, handler.pid);
	const slot = targets.indexOf(targetPid);
	return {
		pid: handler.pid,
		action: `PASS_TO_${slot >= 0 ? slot : 0}`,
		targetPid,
	};
};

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

export const contestOnPlayer = (
	view: PolicyView,
	player: PolicyPlayerView,
): number => {
	let nearest = Infinity;
	let defender: PolicyPlayerView | null = null;
	for (const def of view.players) {
		if (!def.onCourt || def.team === player.team) {
			continue;
		}
		const d = Math.hypot(def.x - player.x, def.y - player.y);
		if (d < nearest) {
			nearest = d;
			defender = def;
		}
	}
	const proximity = Math.max(
		0,
		Math.min(1, (CONTEST_DISTANCE - nearest) / 1.8),
	);
	// Meme bareme que `contestLevel` cote moteur : la qualite du defenseur
	// compte aussi pour un coequipier (sinon le passeur ignore qui le garde).
	const skill = defender ? (defender.attrs.defenseIQ - 50) / 100 : 0;
	return Math.max(0, Math.min(1, proximity * (1 + skill)));
};

/**
 * Meilleur tir credible d'un coequipier. Le classement de zone reste celui
 * calibre (atRim / midRange / three selon la distance) ; on ajoute seulement
 * l'option lowPost dans sa fenetre, pour qu'un interieur adroit ne soit plus
 * juge comme un simple tireur a mi-distance.
 */
const bestMateShot = (
	view: PolicyView,
	mate: PolicyPlayerView,
	mateDist: number,
	contest: number,
): { score: number } | null => {
	const zone: ShotType =
		mateDist > view.cfg.threePointRadius
			? "threePointer"
			: mateDist <= 3.2
				? "atRim"
				: "midRange";
	const candidates: ShotType[] = [zone];
	if (mateDist > 1.2 && mateDist <= 4.8) {
		candidates.push("lowPost");
	}
	let best: { score: number } | null = null;
	for (const shotType of candidates) {
		const p = shotMakeProbability(
			shotType,
			mate.attrs,
			mateDist,
			contest,
			mate.stamina,
			view.cfg,
		);
		if (p < 0.2) {
			continue;
		}
		let score = p * SHOT_VALUE(shotType);
		if (
			shotType === "atRim" ||
			shotType === "putBack" ||
			shotType === "tipIn"
		) {
			score += 0.12;
		}
		score += (1 - contest - 0.5) * 0.2;
		if (!best || score > best.score) {
			best = { score };
		}
	}
	return best;
};

const MISMATCH_ROLLER_PASS_BONUS = 0.62;
const MISMATCH_HANDLER_SHOT_BONUS = 0.08;
const PASS_LANE_PENALTY_HALFCOURT = 0.12;
const FASTBREAK_NO_ADVANTAGE_PENALTY = 1.2;

export class HeuristicPolicy implements MatchPolicy {
	id = "heuristic-v1";
	version = "1.0.0";
	kind: "heuristic" | "neural" = "heuristic";

	move(view: PolicyView): MoveIntent[] {
		return computeMoveIntents(view);
	}

	decide(view: PolicyView): ActionDecision[] {
		const handler = view.players.find(
			(p) => p.pid === view.handlerPid && p.onCourt,
		);
		if (!handler) {
			return [{ pid: -1, action: "HOLD" }];
		}

		const dist = distance(handler, view.hoop);
		const fastBreak = view.transition?.fastBreak === true;
		const transitionActive = view.transition?.active === true;
		// Etat de coordination : PnR pose/switch/mismatch. Optionnel en test.
		const coordination = view.coordination ?? screenCoordination(view);
		// Espace libre autour du porteur : boulevard vers le cercle, isolement 1v1.
		const space = spaceOf(view);
		// En contre-attaque, un avantage net permet de finir au cercle ; sans
		// avantage (1 contre 1, couloir bouche), on ne force pas le tir interieur.
		const fastBreakHasAdvantage =
			view.transition === undefined ||
			view.transition.numbersAdvantage >= 2 ||
			view.transition.clearPathToRim;
		const options: ShotOption[] = [];
		const offer = (shotType: ShotType, feasible: boolean) => {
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
				if (
					!fastBreakHasAdvantage &&
					(shotType === "atRim" || shotType === "lowPost")
				) {
					score -= FASTBREAK_NO_ADVANTAGE_PENALTY;
				}
			} else if (remaining > 0) {
				score -= remaining * SHOT_TIME_PREFERENCE_SLOPE;
			}
			if (
				coordination.screenMismatch === "handler" &&
				(shotType === "atRim" || shotType === "lowPost")
			) {
				score += MISMATCH_HANDLER_SHOT_BONUS;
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
		let forcedPassPid: number | null = null;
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
					// Le trace n'est une intention de passe que si le porteur est
					// lui-meme au depart dessine : sinon un schema lointain forcait
					// la balle vers un receveur hors de portee.
					const handlerToStart = Math.hypot(
						handler.x - pass.from.x,
						handler.y - pass.from.y,
					);
					if (handlerToStart > 3.5) {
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
		let passBest: { pid: number; score: number } | null = null;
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
				// En transition (fenetre active, meme sans avantage chiffre), on ne
				// passe qu'a un coequipier qui avance : la passe arriere tue la
				// contre-attaque. Avant 1.26.0 la garde n'existait que si le booléen
				// `fastBreak` etait vrai, trop strict (2v2, defenseurs a 1-2 m...).
				if ((fastBreak || transitionActive) && mateDist > dist - 0.5) {
					continue;
				}
				const contest = contestOnPlayer(view, mate);
				const mateShot = bestMateShot(view, mate, mateDist, contest);
				if (!mateShot) {
					continue;
				}
				let score = mateShot.score;
				// Risque de passe : interception, perte de rythme. Il croit avec la
				// circulation deja jouee (base 0,34 depuis 1.25.0, contre 0,18 avant :
				// avec la penalite de couloir en jeu place et le rythme 16,2 s, la
				// base a ete relevee pour contenir les passes forcees). Sans cela, un
				// coequipier demarque bat systematiquement le porteur presse et la
				// balle tourne jusqu'au cap (4,3 passes/possession mesurees).
				score -= 0.34 + 0.18 * view.passCount;
				// En contre-attaque, la progression vers le panier et le couloir
				// pesent : une passe en avant vers un homme demarque vaut mieux
				// qu'une passe traversee. En attaque placee, le couloir encombre
				// pese aussi (penalite plus legere que la progression de transition).
				if (fastBreak) {
					score += Math.max(-0.45, Math.min(0.15, (dist - mateDist) * 0.03));
					score -= Math.max(0, distance(handler, mate) - 5.5) * 0.02;
					score -= laneContest(view, handler, mate) * 0.18;
				} else {
					score -=
						laneContest(view, handler, mate) * PASS_LANE_PENALTY_HALFCOURT;
				}
				// Switch : le petit se retrouve sur le grand roll -> passe bonus.
				if (
					coordination.screenMismatch === "roller" &&
					mate.pid === coordination.screenSetterPid
				) {
					score += MISMATCH_ROLLER_PASS_BONUS;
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
			if (!transitionActive || !forcedBackward) {
				return [passDecision(view, handler, forcedPassPid)];
			}
		}
		// Marge de base 0,34 depuis 1.25.0 (0,20 avant) : la circulation de balle
		// est le moteur visible d'un systeme offensif — mesuré : cap 2 passes =
		// 1,81 passe/possession, le porteur fixe son spot puis tire.
		// Tactique `ballMovement` (moteur 1.18.0) : 50 -> marge 0,34 exactement ;
		// plus haut = seuil plus bas (plus de circulation), plus bas = seuil monte.
		const passMargin =
			0.34 *
			(2 -
				passMarginFactor(
					view.ballMovement === undefined ? 50 : view.ballMovement,
				));
		// Lecture de l'espace libre (1.26.0) : si le couloir vers le cercle est
		// grand ouvert, on le prend ; un fort dribbleur isole tente d'eliminer son
		// defenseur pour creer de l'espace. Le mouvement sait ensuite attacker le
		// cercle ou faire le 1v1 (voir `movement.ts`).
		let driveValue = -Infinity;
		if (dist > 3.2) {
			if (space.boulevard) {
				driveValue =
					0.95 +
					0.2 * (handler.attrs.insideShooting / 100) +
					0.15 * (handler.attrs.speed / 100) +
					0.15 * space.rimLaneOpen;
			} else {
				const ballHandling = handler.attrs.ballHandling ?? 50;
				if (
					space.isolation &&
					ballHandling >= 55 &&
					space.isolationAdvantage > 0
				) {
					driveValue =
						0.78 +
						0.35 * Math.max(0, Math.min(1, space.isolationAdvantage / 50)) +
						0.12 * space.rimLaneOpen +
						0.1 * (handler.attrs.offenseIQ / 100);
				}
			}
		}
		if (
			!mustShoot &&
			view.actionMask[actionIndex("DRIBBLE_TO")] === 1 &&
			driveValue > 0 &&
			(!selfBest || driveValue > selfBest.score) &&
			(!passBest || driveValue > passBest.score)
		) {
			return [{ pid: handler.pid, action: "DRIBBLE_TO" }];
		}
		if (
			passBest &&
			(!selfBest || passBest.score > selfBest.score + passMargin)
		) {
			return [passDecision(view, handler, passBest.pid)];
		}
		// Seuil de tir realiste : un trois points doit valoir au moins 0,97 point
		// d'esperance (1,0 avant 1.25.0, recalibre avec la penalite de couloir),
		// un deux points 0,82 (le tir interieur genere en plus des fautes et des
		// rebonds offensifs).
		const threshold =
			selfBest && selfBest.shotType === "threePointer" ? 0.97 : 0.82;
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
