/**
 * Mouvement collectif (spacing attaque, coupes sans ballon, defense individuelle).
 * Partie commune aux politiques : le modele entraine porte la decision discrete,
 * le mouvement reste deterministe et lisible (choix documente, spec J4).
 *
 * Aucun appel au RNG ici : les cibles ne dependent que de la geometrie courante,
 * des attributs et de l'avancement de la possession. Mais ces cibles entrent dans
 * les decisions (distances, contestation), donc dans les statistiques — d'ou la
 * re-mesure de calibration obligatoire apres tout changement (spec 15,
 * `tools/calibrate.mjs`, et la porte `tests/realism.test.ts`).
 */
import { clampPosition, type Vec2 } from "../court.ts";
import type { MoveIntent, PolicyPlayerView, PolicyView } from "./policy.ts";

const clampToCourt = (x: number, y: number, view: PolicyView): Vec2 =>
	clampPosition(x, y, view.cfg);

/**
 * Oscillation deterministe et douce : rend le mouvement credible sans RNG.
 *
 * Regle mesuree sur la comparaison SportVU : ni plus court ni plus fort. Remplacer
 * cette periode de 5,5 s par 2,2 s (pour approcher la vitesse mediane reelle de
 * 1,42 m/s) faisait exploser l'acceleration (x2,01 au p90), le demi-tour (x2,46)
 * et la distance par minute (x1,19) — un joueur qui s'agite n'est pas un joueur
 * qui marche. L'ecart de vitesse mediane se règle par un deplacement rectiligne
 * (relocation d'un spot a l'autre), pas par une amplitude plus nerveuse : c'est la
 * voie ouverte, documentee dans `reports/kinematique-reelle-vs-moteur.md`.
 */
const jitter = (tick: number, pid: number, phase: number): number =>
	Math.sin((tick + pid * 17 + phase * 31) * 0.019) * 0.45;

/** Interpolation avec acceleration et decelution : pas de demarrage a cold. */
const smoothstep = (x: number): number => x * x * (3 - 2 * x);

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

const dist = (
	a: { x: number; y: number },
	b: { x: number; y: number },
): number => Math.hypot(a.x - b.x, a.y - b.y);

/* ------------------------------------------------------------------ coupes */

/** Un attaquant ne coupe que depuis assez loin du cercle. */
const CUT_MIN_DIST = 3.2;
/** Deja deux hommes dans la raquette : une troisieme coupe n'apporte rien. */
const LANE_LIMIT = 2;
const LANE_RADIUS = 2.6;
/** Cycle d'une coupe (s de jeu) : aller, marquer l'arret, revenir. */
const CUT_OUT_S = 1.25;
const CUT_HOLD_S = 0.9;
const CUT_BACK_S = 1.7;
/** Deux coupeurs par possession, espaces de quelques secondes. */
const CUTTERS_PER_POSSESSION = 2;
const CUT_FIRST_S = 1.6;
const CUT_SPACING_S = 4.2;
/** Pres de la fin du plan de possession, on ne relance pas une coupe. */
const CUT_LATE_MARGIN_S = 1.5;
/** Distance max qu'un defenseur cote faible parcourt pour venir en aide (m). */
const MAX_HELP_SAG_M = 2.6;
/**
 * Couloir de jeu du porteur (m). Un coequipier dont le spot est laisse a portee
 * de bras du ballon en est deplace : c'est la « clear out » reelle, sans laquelle
 * le poste bas et le porteur se marchent dessus. Mesure cinematique : dans le demi-
 * terrain pose, le porteur etait le voisin le plus proche d'un coequipier jusqu'a
 * 57 % des frames selon la carte des spots (48 % avec l'ancienne), a ~0,8 m.
 */
const SPACING_CLEAR_M = 2.6;
/** En dessous de cette distance au porteur (m), la direction prend le panier. */
const SPACING_BLEND_M = 0.5;

/* ------------------------------------------------------------------ ecrans */

/** Un ecran se pose loin du cercle : dans la raquette il est illegal et inutile. */
const SCREEN_MIN_RIM_M = 3.0;
/** Le poseur ne s'installe pas dans le corps du defenseur (m). */
const SCREEN_LEGAL_M = 0.95;
/** Portee d'un ecran : on ecranne un partenaire proche, pas l'aile opposee (m). */
const SCREEN_MAX_REACH_M = 5.5;
/** Timeline (s de jeu) : rejoindre, etablir, tenir, relacher. */
const SCREEN_FIRST_S = 2.6;
const SCREEN_SET_S = 1;
const SCREEN_HOLD_S = 1.5;
const SCREEN_RELEASE_S = 2.5;
/** Le coureur ne part qu'une fois l'ecran etabli, et le contournement se lit. */
const SCREEN_RUN_AT_S = SCREEN_FIRST_S + SCREEN_SET_S + 0.35;
/** Ecart du point de passage par rapport a la route directe (m). */
const SCREEN_BEND_M = 1.6;

/* ------------------------------------------------ ecran sur ballon (PnR) */

/** Timeline PnR (s de jeu) : rejoindre, s'etablir, tenir le drive, relacher. */
const BALL_SCREEN_FIRST_S = 2.0;
const BALL_SCREEN_SET_S = 0.8;
const BALL_SCREEN_HOLD_S = 1.6;
/** Fenetre de drive/roll apres le relachement ; ensuite tout redevient normal. */
const BALL_SCREEN_AFTER_S = 3.0;
/** Distance porteur -> ecran (m) : l'ecran se pose DEVANT le porteur. */
const BALL_SCREEN_GAP_M = 1.7;
/** Un porteur deja au contact du cercle ne lance pas un PnR (m). */
const BALL_SCREEN_MIN_RIM_M = 6.0;
/** Profondeur du drop defensif derriere l'ecran (m). */
const BALL_SCREEN_DROP_M = 2.6;
/** Le roll s'arrete court du cercle (m) : poseur a la ligne de LF courte. */
const BALL_SCREEN_ROLL_RIM_M = 1.9;
/** Ecart du passage du porteur autour de l'ecran (m). */
const BALL_SCREEN_HANDLER_BEND_M = 0.9;
/**
 * ICE (dit « down » ou « blue ») : le defenseur du porteur nie le MILIEU et
 * renvoie le drive vers la ligne de fond. Il se place cote axial du porteur,
 * pas entre l'ecran et le panier : c'est l'inverse geometrique du drop, et ca
 * se lit a l'oeil — le porteur est pousse le long de la ligne de fond.
 */
const BALL_SCREEN_ICE_DENY_M = 1.15;
/** Sous ICE, le grand remplace l'aide axiale refusee : il serre le roll. */
const BALL_SCREEN_ICE_TAG_M = 0.9;
/** Profondeur de contestation sur un homme herite par un switch (m). */
const BALL_SCREEN_SWITCH_DEPTH_M = 1.2;

/** Phase du PnR a un instant de possession ; null = termine (ou pas de plan). */
const ballScreenPhase = (
	elapsed: number,
): "walk" | "set" | "hold" | "after" | null => {
	const set = BALL_SCREEN_FIRST_S + BALL_SCREEN_SET_S;
	const hold = set + BALL_SCREEN_HOLD_S;
	const after = hold + BALL_SCREEN_AFTER_S;
	if (elapsed < BALL_SCREEN_FIRST_S) {
		return "walk";
	}
	if (elapsed < set) {
		return "set";
	}
	if (elapsed < hold) {
		return "hold";
	}
	if (elapsed < after) {
		return "after";
	}
	return null;
};

type BallScreenPlan = {
	setterPid: number;
	/** Ou l'ecran se pose : devant le porteur, sur sa ligne de drive. */
	point: Vec2;
	/** Epaule du porteur : le passage autour de l'ecran, cote defenseur eloigne. */
	elbow: Vec2;
	/** Cible du roll du poseur : court, a l'entree de la raquette. */
	roll: Vec2;
	/** Point de drop du defenseur du porteur : derriere l'ecran, sur la ligne. */
	drop: Vec2;
};

/**
 * Plan d'ecran sur ballon. L'EXISTENCE du plan est decidee par le moteur au
 * plan de possession (`view.ballScreen`, tire sur le canal "poss") ; ici, tout
 * reste deterministe et calcule sur la geometrie courante, comme l'ecran sans
 * ballon : le poseur le plus grand rejoint un point devant le porteur, le
 * porteur double l'epaule la plus ecartee de son defenseur, le poseur roule
 * court, et le defenseur du porteur coule derriere l'ecran (drop coverage).
 */
const ballScreenPlan = (
	view: PolicyView,
	handlerPid: number | null,
): BallScreenPlan | null => {
	if (!view.ballScreen || handlerPid === null) {
		return null;
	}
	const handler = view.players.find((p) => p.pid === handlerPid && p.onCourt);
	if (!handler || view.ball.holderId !== handlerPid) {
		return null;
	}
	// Trop pres du cercle : c'est un post-up, pas un PnR.
	if (dist(handler, view.hoop) < BALL_SCREEN_MIN_RIM_M) {
		return null;
	}
	// Le poseur : le plus grand coequipier sur le terrain (jamais le porteur).
	const setter = view.players
		.filter(
			(p) => p.onCourt && p.team === view.possession && p.pid !== handlerPid,
		)
		.sort((a, b) => b.attrs.height - a.attrs.height || a.pid - b.pid)[0];
	if (!setter) {
		return null;
	}
	// Point d'ecran : DEVANT LE SPOT du porteur, sur la ligne spot -> panier —
	// jamais sur sa position courante (meme regle que l'ecran sans ballon :
	// sinon le point fuit devant le porteur a chaque recalcul et le drive ne
	// finit jamais de « doubler l'epaule »). Le spot est ou il a pris le ballon.
	const anchor = view.spotAssignments[handler.pid] ?? {
		x: handler.x,
		y: handler.y,
	};
	const dx = view.hoop.x - anchor.x;
	const dy = view.hoop.y - anchor.y;
	const len = Math.hypot(dx, dy) || 1;
	const point = clampToCourt(
		anchor.x + (dx / len) * BALL_SCREEN_GAP_M,
		anchor.y + (dy / len) * BALL_SCREEN_GAP_M,
		view,
	);
	// Le porteur a deja quitte son spot vers le cercle : l'ecran ne le rattrape
	// pas, la possession continue sans PnR (le plan devient nul).
	if (dist(handler, point) > 4.5) {
		return null;
	}
	// Epaule : de part et d'autre de la ligne, cote oppose au defenseur presse
	// (meme regle que l'ecran sans ballon — on fuit le corps a doubler).
	const perpX = -dy / len;
	const perpY = dx / len;
	let nearest = Infinity;
	let defender: PolicyPlayerView | null = null;
	for (const d of view.players) {
		if (!d.onCourt || d.team === view.possession) {
			continue;
		}
		const d0 = dist(d, handler);
		if (d0 < nearest) {
			nearest = d0;
			defender = d;
		}
	}
	const side = defender
		? (defender.x - point.x) * perpX + (defender.y - point.y) * perpY >= 0
			? -1
			: 1
		: 1;
	const elbow = clampToCourt(
		point.x + perpX * side * BALL_SCREEN_HANDLER_BEND_M,
		point.y + perpY * side * BALL_SCREEN_HANDLER_BEND_M,
		view,
	);
	// Roll court : entre l'ecran et le cercle, sur la ligne de drive.
	const roll = clampToCourt(
		view.hoop.x - (dx / len) * BALL_SCREEN_ROLL_RIM_M,
		view.hoop.y - (dy / len) * BALL_SCREEN_ROLL_RIM_M,
		view,
	);
	// Drop : derriere l'ecran, sur la ligne de drive (couverture "drop").
	const drop = clampToCourt(
		point.x + (dx / len) * BALL_SCREEN_DROP_M,
		point.y + (dy / len) * BALL_SCREEN_DROP_M,
		view,
	);
	return { setterPid: setter.pid, point, elbow, roll, drop };
};

/** Duree du contournement de l'ecran : une epaule se double, ca prend une seconde. */
const SCREEN_ELBOW_S = 1;

/**
 * Phase de l'ecran a un instant de possession. `set` = l'ecran est tenu : le
 * poseur ne doit plus osciller, un ecran qui bouge est une faute.
 */
const screenPhase = (elapsed: number): "walk" | "set" | "after" | null => {
	const set = SCREEN_FIRST_S + SCREEN_SET_S;
	const release = set + SCREEN_HOLD_S;
	if (elapsed < SCREEN_FIRST_S || elapsed > release + SCREEN_RELEASE_S) {
		return null;
	}
	if (elapsed < set) {
		return "walk";
	}
	if (elapsed < release) {
		return "set";
	}
	return "after";
};

/**
 * L'ecran d'une possession : le plus grand pose, le plus vif a portee court.
 *
 * Volontairement calcule uniquement sur des donnees stables a la possession
 * (spots, attributs, paniers) : si la decision dependait de l'instant courant ou
 * des positions en direct, le roster des coupeurs changerait en cours de route et
 * le mouvement deviendrait illisible. La phase (rejoindre / tenir / relacher) est
 * donnee separement par `screenPhase`.
 *
 * Le point d'ecran est calcule sur les SPOTS, jamais sur la position courante du
 * defenseur : sinon le poseur le poursuivrait et l'ecran serait en mouvement —
 * une faute, et un comportement non reproductible d'une image a l'autre. La
 * position attendue du defenseur vient de la meme regle que sa cible (entre son
 * homme et son panier).
 */
const screenPlan = (view: PolicyView, handlerPid: number | null) => {
	// La possession doit etre assez longue pour heberger l'ecran entier.
	if (view.plannedShotAt < SCREEN_RUN_AT_S + CUT_OUT_S + 1) {
		return null;
	}
	const offense = view.players.filter(
		(p) => p.onCourt && p.team === view.possession && p.pid !== handlerPid,
	);
	if (offense.length < 2) {
		return null;
	}
	const spotOf = (pid: number): Vec2 | undefined => view.spotAssignments[pid];
	const byHeight = offense
		.slice()
		.sort((a, b) => b.attrs.height - a.attrs.height || a.pid - b.pid);
	const setter = byHeight[0];
	const setterSpot = spotOf(setter.pid) ?? { x: setter.x, y: setter.y };
	// On ecranne un partenaire a portee de bras, pas l'aile opposee.
	const runner = offense
		.filter((p) => p.pid !== setter.pid)
		.filter((p) => {
			const spot = spotOf(p.pid);
			return (
				spot !== undefined &&
				dist(spot, view.hoop) > CUT_MIN_DIST &&
				dist(spot, setterSpot) <= SCREEN_MAX_REACH_M
			);
		})
		.sort(
			(a, b) =>
				b.attrs.speed +
					b.attrs.offenseIQ * 0.5 -
					(a.attrs.speed + a.attrs.offenseIQ * 0.5) || a.pid - b.pid,
		)[0];
	if (!runner) {
		return null;
	}
	const runnerSpot = spotOf(runner.pid)!;
	// Pas de defenseur attitre, rien a ecranner.
	const guardPlayer = view.players.find(
		(p) => p.onCourt && p.assignedManPid === runner.pid,
	);
	if (!guardPlayer) {
		return null;
	}
	// Le defenseur du coureur, a sa position de deny (entre son homme et son panier).
	const gx = view.hoop.x - runnerSpot.x;
	const gy = view.hoop.y - runnerSpot.y;
	const glen = Math.hypot(gx, gy) || 1;
	const guard: Vec2 = {
		x: runnerSpot.x + (gx / glen) * 1.6,
		y: runnerSpot.y + (gy / glen) * 1.6,
	};
	// L'ecran se pose entre ce defenseur et la direction de la coupe.
	const lane = laneTarget(view, runner.pid);
	const px = lane.x - guard.x;
	const py = lane.y - guard.y;
	const plen = Math.hypot(px, py) || 1;
	const point: Vec2 = clampToCourt(
		guard.x + (px / plen) * SCREEN_LEGAL_M,
		guard.y + (py / plen) * SCREEN_LEGAL_M,
		view,
	);
	if (dist(point, view.hoop) < SCREEN_MIN_RIM_M) {
		return null;
	}
	if (dist(setterSpot, point) > SCREEN_MAX_REACH_M) {
		return null;
	}
	// Le coude est un vrai point de passage, ecarte de la route directe : c'est ce
	// qui se lit comme « doubler l'epaule de l'ecran ». Il est choisi du cote
	// oppose au defenseur (le coureur s'eloigne de lui), et le poseur se trouve
	// deja entre les deux — l'ecran est a l'interieur du coude.
	const routeX = lane.x - runnerSpot.x;
	const routeY = lane.y - runnerSpot.y;
	const rlen = Math.hypot(routeX, routeY) || 1;
	const perpX = -routeY / rlen;
	const perpY = routeX / rlen;
	const mid: Vec2 = {
		x: runnerSpot.x + routeX * 0.45,
		y: runnerSpot.y + routeY * 0.45,
	};
	const sideA: Vec2 = {
		x: mid.x + perpX * SCREEN_BEND_M,
		y: mid.y + perpY * SCREEN_BEND_M,
	};
	const sideB: Vec2 = {
		x: mid.x - perpX * SCREEN_BEND_M,
		y: mid.y - perpY * SCREEN_BEND_M,
	};
	const chosen = dist(sideA, guard) >= dist(sideB, guard) ? sideA : sideB;
	const elbow: Vec2 = clampToCourt(chosen.x, chosen.y, view);
	return { setterPid: setter.pid, runnerPid: runner.pid, point, elbow };
};

/**
 * Avancement d'une coupe dans la possession : 0 a sa position, 1 au panier.
 * L'arret d'un demi-temps de passe (CUT_HOLD_S) est ce qui rend la coupe
 * lisible : le joueur presente une cible, il ne traverse pas le cadre.
 */
const cutProgress = (elapsed: number, start: number): number => {
	const t = elapsed - start;
	if (t <= 0) {
		return 0;
	}
	if (t < CUT_OUT_S) {
		return smoothstep(t / CUT_OUT_S);
	}
	if (t < CUT_OUT_S + CUT_HOLD_S) {
		return 1;
	}
	const back = t - CUT_OUT_S - CUT_HOLD_S;
	if (back >= CUT_BACK_S) {
		return 0;
	}
	return 1 - smoothstep(back / CUT_BACK_S);
};

/** Vers quel point de raquette on coupe : le cote faible, legerement variable. */
const laneTarget = (view: PolicyView, pid: number): Vec2 => {
	const towardCenter = view.hoop.x < view.cfg.courtLength / 2 ? 1 : -1;
	const weakSide = view.ball.y >= view.hoop.y ? -1 : 1;
	return clampToCourt(
		view.hoop.x + towardCenter * (0.9 + (pid % 3) * 0.35),
		view.hoop.y + weakSide * (0.55 + (pid % 4) * 0.3),
		view,
	);
};

/**
 * « Clear out » : deplace un spot pris par le couloir du porteur. La poussee est
 * continue (proportionnelle au recouvrement, dirigee a l'opposee du ballon), donc
 * la cible glisse avec le porteur et le joueur revient seul des qu'il le lache :
 * aucun etat a memoriser, aucune bascule image par image.
 */
const clearOut = (spot: Vec2, handler: Vec2, hoop: Vec2): Vec2 => {
	const d = dist(spot, handler);
	if (d >= SPACING_CLEAR_M) {
		return spot;
	}
	const awayX = spot.x - handler.x;
	const awayY = spot.y - handler.y;
	const away = Math.hypot(awayX, awayY);
	const outwardX = spot.x - hoop.x;
	const outwardY = spot.y - hoop.y;
	const outward = Math.hypot(outwardX, outwardY) || 1;
	// Sous SPACING_BLEND_M, « s'eloigner du porteur » devient une direction de
	// bruit : sans mélange progressif vers une direction stable (l'exterieur du
	// panier), 5 cm de ballon deplacaient la cible de 1,6 m — un coequipier qui
	// teleporte d'un cote puis de l'autre a chaque dribble.
	const blend = Math.min(1, away / SPACING_BLEND_M);
	const ux =
		(away > 1e-6 ? awayX / away : 0) * blend +
		(outwardX / outward) * (1 - blend);
	const uy =
		(away > 1e-6 ? awayY / away : 0) * blend +
		(outwardY / outward) * (1 - blend);
	const norm = Math.hypot(ux, uy) || 1;
	const push = SPACING_CLEAR_M - d;
	return { x: spot.x + (ux / norm) * push, y: spot.y + (uy / norm) * push };
};

/**
 * Qui coupe et a quel instant de la possession. Les plus vifs et les plus
 * intelligents offensivement prennent l'initiative — ce sont aussi ceux qui
 * finissent au panier, donc le lien attribut -> deplacement est conserve.
 * Le coureur de l'ecran part avec l'ecran (jamais avant qu'il soit etabli) et le
 * poseur est exclu des coupeurs : il a autre chose a faire.
 */
const cutSchedule = (
	view: PolicyView,
	handlerPid: number | null,
	plan: { runnerPid: number; setterPid: number } | null,
	ballSetterPid: number | null,
): Map<number, number> => {
	const offense = view.players.filter(
		(p) => p.onCourt && p.team === view.possession && p.pid !== handlerPid,
	);
	const ranked = offense
		.slice()
		.filter((p) => p.pid !== plan?.setterPid && p.pid !== ballSetterPid)
		.sort(
			(a, b) =>
				b.attrs.speed +
					b.attrs.offenseIQ * 0.5 -
					(a.attrs.speed + a.attrs.offenseIQ * 0.5) || a.pid - b.pid,
		)
		.filter((p) => {
			const spot = view.spotAssignments[p.pid];
			return spot !== undefined && dist(spot, view.hoop) > CUT_MIN_DIST;
		});
	const schedule = new Map<number, number>();
	if (plan) {
		const runner = ranked.find((p) => p.pid === plan.runnerPid);
		if (runner) {
			schedule.set(runner.pid, SCREEN_RUN_AT_S);
		}
	}
	for (const player of ranked) {
		if (schedule.size >= CUTTERS_PER_POSSESSION || schedule.has(player.pid)) {
			continue;
		}
		schedule.set(
			player.pid,
			CUT_FIRST_S + schedule.size * CUT_SPACING_S + (player.pid % 3) * 0.35,
		);
	}
	return schedule;
};

export const computeMoveIntents = (view: PolicyView): MoveIntent[] => {
	const intents: MoveIntent[] = [];
	const offense = view.possession;
	const players = view.players;

	// PnR : si la possession a planifie un ecran sur ballon, il REMPLACE l'ecran
	// sans ballon (une possession, une action centrale lisible).
	const ballPlan = ballScreenPlan(view, view.handlerPid);
	const ballStage =
		ballPlan === null ? null : ballScreenPhase(view.possessionElapsed);
	const plan = ballPlan === null ? screenPlan(view, view.handlerPid) : null;
	// Position courante du porteur : seule reference de la « clear out ». Elle est
	// lisible par le joueur, pas memorisee, donc le deplacement reste continu.
	const handlerNow =
		view.handlerPid === null
			? null
			: (players.find((p) => p.pid === view.handlerPid && p.onCourt) ?? null);
	// Le plan est stable sur toute la possession ; seule la phase depend de
	// l'instant (rejoindre, tenir, relacher).
	const screenStage =
		plan === null ? null : screenPhase(view.possessionElapsed);
	const schedule = cutSchedule(
		view,
		view.handlerPid,
		plan,
		ballPlan?.setterPid ?? null,
	);
	const cutAmount = new Map<number, number>();
	if (schedule.size > 0) {
		// Deja du monde dans la raquette : on n'y envoie pas tout le monde.
		const inLane = players.filter(
			(p) =>
				p.onCourt && p.team === offense && dist(p, view.hoop) < LANE_RADIUS,
		).length;
		const late =
			view.possessionElapsed > view.plannedShotAt - CUT_LATE_MARGIN_S;
		for (const [pid, start] of schedule) {
			if (late || !players.some((p) => p.pid === pid && p.onCourt)) {
				continue;
			}
			const progress = cutProgress(view.possessionElapsed, start);
			if (progress <= 0) {
				continue;
			}
			const alreadyCutting = [...cutAmount.values()].filter(
				(v) => v > 0.5,
			).length;
			if (inLane + alreadyCutting >= LANE_LIMIT) {
				continue;
			}
			cutAmount.set(pid, progress);
		}
	}

	for (const p of players) {
		if (!p.onCourt) {
			continue;
		}

		if (p.team === offense) {
			const spot = view.spotAssignments[p.pid];
			const isHandler = p.pid === view.handlerPid;
			const cutting = cutAmount.get(p.pid) ?? 0;
			const base = spot ?? { x: p.x, y: p.y };
			const ballSetter = ballPlan !== null && ballPlan.setterPid === p.pid;
			const ballDrive =
				isHandler &&
				ballPlan !== null &&
				ballStage !== null &&
				ballStage !== "walk";
			const setterHolding =
				plan !== null &&
				screenStage !== null &&
				screenStage !== "after" &&
				plan.setterPid === p.pid;
			const elbowLeg =
				plan !== null &&
				plan.runnerPid === p.pid &&
				cutting > 0 &&
				view.possessionElapsed < SCREEN_RUN_AT_S + SCREEN_ELBOW_S;
			let target: Vec2 = base;
			let state = isHandler ? "HANDLER" : "SPOT";
			// Un joueur qui va droit (ecran, coupe) n'oscille pas : l'oscillation est
			// le bruit de fond d'un joueur qui attend, pas d'une intention.
			let wobble = 1;
			if (ballSetter && ballPlan && ballStage !== null) {
				// PnR : le poseur rejoint son point et tient l'ecran (pas
				// d'oscillation — un ecran mobile est une faute), puis ROULE court.
				target = ballPlan.point;
				state = "SCREEN";
				wobble = 0;
				if (ballStage === "after") {
					target = ballPlan.roll;
					state = "CUT"; // le roll se lit comme une coupe au cercle (trainee)
				}
			} else if (ballDrive && ballPlan) {
				// Le porteur double l'epaule de l'ecran, puis finit au cercle :
				// deux jambes lisibles (contourner, puis attaquer).
				target = dist(p, ballPlan.elbow) > 1.1 ? ballPlan.elbow : ballPlan.roll;
				state = "HANDLER";
				wobble = 0;
			} else if (setterHolding && plan) {
				target = plan.point;
				state = "SCREEN";
				wobble = 0;
			} else if (elbowLeg && plan) {
				target = {
					x: base.x + (plan.elbow.x - base.x) * cutting,
					y: base.y + (plan.elbow.y - base.y) * cutting,
				};
				state = "CUT";
				wobble = 0;
			} else if (cutting > 0) {
				const lane = laneTarget(view, p.pid);
				target = {
					x: base.x + (lane.x - base.x) * cutting,
					y: base.y + (lane.y - base.y) * cutting,
				};
				state = "CUT";
				wobble = 0;
			}
			if (state === "SPOT" && handlerNow !== null) {
				target = clearOut(target, handlerNow, view.hoop);
			}
			// Le porteur presse quand le shot clock s'epuise.
			const urgency = view.shotClock < 6 ? 1.35 : 1;
			const amplitude = isHandler ? wobble * 0.7 * urgency : wobble;
			const jx = amplitude * jitter(view.tick, p.pid, 0);
			const jy = amplitude * jitter(view.tick, p.pid, 1);
			const c = clampToCourt(target.x + jx, target.y + jy, view);
			intents.push({
				pid: p.pid,
				x: c.x,
				y: c.y,
				state: cutting > 0.2 && state !== "SCREEN" ? "CUT" : state,
			});
		} else {
			const man = p.assignedManPid;
			const manPlayer =
				man === null ? null : (players.find((q) => q.pid === man) ?? null);
			if (!manPlayer) {
				const c = clampToCourt(
					(p.x + view.hoop.x) / 2,
					(p.y + view.hoop.y) / 2,
					view,
				);
				intents.push({ pid: p.pid, x: c.x, y: c.y, state: "HELP" });
				continue;
			}
			// Position defensive : entre son homme et le panier ATTAQUE (view.hoop)
			// — c'est le panier que la defense protege. `ownHoop` est celui que
			// l'ATTAQUE protege, a l'autre bout du terrain : l'utiliser placait
			// chaque defenseur du mauvais cote de son homme, tourné vers son camp
			// (constate en demo : ~50 % des defenseurs dans leur moitie en
			// possession installée — moteur 1.10.0 corrige).
			const dx = view.hoop.x - manPlayer.x;
			const dy = view.hoop.y - manPlayer.y;
			const len = Math.hypot(dx, dy) || 1;
			const guardingHandler = manPlayer.pid === view.handlerPid;
			const manCutting = cutAmount.get(manPlayer.pid) ?? 0;
			const awayFromBall = dist(manPlayer, view.ball) > 4.5;
			let tx: number;
			let ty: number;
			let state: string;
			// Couverture decidee par la defense (moteur 1.12.0) : les trois
			// geometries partagent le meme plan d'ecran, seul le placement change.
			const coverage =
				ballPlan && ballStage !== null ? view.ballScreenCoverage : null;
			// L'echange d'hommes ne se joue que quand l'ecran est pose et vivant :
			// sauter avant l'ecran est une faute et un telegraphe.
			const switchNow =
				coverage === "switch" &&
				(ballStage === "hold" || ballStage === "after");
			const guardingSetter = ballPlan !== null && man === ballPlan.setterPid;
			const setterPlayer =
				ballPlan === null
					? null
					: (players.find((q) => q.pid === ballPlan.setterPid && q.onCourt) ??
						null);
			if (guardingHandler && switchNow && setterPlayer) {
				// SWITCH : le defenseur du porteur herite du poseur. Le mismatch est
				// ASSUME — un grand reste hors du cercle sur un petit — et c'est
				// precisement ce qu'un profil adverse exploitera (v1.13.0).
				const sx = view.hoop.x - setterPlayer.x;
				const sy = view.hoop.y - setterPlayer.y;
				const sl = Math.hypot(sx, sy) || 1;
				tx = setterPlayer.x + (sx / sl) * 1.6;
				ty = setterPlayer.y + (sy / sl) * 1.6;
				state = "SWITCH";
			} else if (guardingSetter && switchNow && handlerNow) {
				// ... et l'homme du poseur herite du PORTEUR : le petit se retrouve
				// sur le grand, d'ou le post-up bas que l'attaque peut chercher.
				const hx = view.hoop.x - handlerNow.x;
				const hy = view.hoop.y - handlerNow.y;
				const hl = Math.hypot(hx, hy) || 1;
				tx = handlerNow.x + (hx / hl) * BALL_SCREEN_SWITCH_DEPTH_M;
				ty = handlerNow.y + (hy / hl) * BALL_SCREEN_SWITCH_DEPTH_M;
				state = "SWITCH";
			} else if (guardingHandler && coverage === "ice") {
				// ICE : denial axial, drive renvoye vers la ligne de fond.
				const towardMiddle = manPlayer.y <= view.cfg.courtWidth / 2 ? 1 : -1;
				tx = manPlayer.x + (dx / len) * 1.0;
				ty = manPlayer.y + towardMiddle * BALL_SCREEN_ICE_DENY_M;
				state = "ICE";
			} else if (guardingSetter && coverage === "ice") {
				// Le grand tient le roll de tres pres : sous ICE, personne d'autre ne
				// viendra gener le porteur a l'interieur.
				const rx = view.hoop.x - manPlayer.x;
				const ry = view.hoop.y - manPlayer.y;
				const rl = Math.hypot(rx, ry) || 1;
				tx = manPlayer.x + (rx / rl) * BALL_SCREEN_ICE_TAG_M;
				ty = manPlayer.y + (ry / rl) * BALL_SCREEN_ICE_TAG_M;
				state = "TAG";
			} else if (guardingHandler && ballPlan && ballStage !== null) {
				// DROP (couverture historique du moteur, reste le defaut) : on ne
				// franchit pas l'ecran, on coule derriere, sur la ligne de drive, a
				// hauteur du poseur. Le porteur garde un instant libre, le roll reste
				// couvert par le deny du poseur (deja cote panier depuis le fix 1.10.0).
				tx = ballPlan.drop.x;
				ty = ballPlan.drop.y;
				state = "DROP";
			} else if (guardingHandler) {
				const depth = view.contest > 0.5 ? 0.9 : 1.2;
				tx = manPlayer.x + (dx / len) * depth;
				ty = manPlayer.y + (dy / len) * depth;
				state = "CONTEST";
			} else if (manCutting > 0.15) {
				// Il coupe : on le talonne entre lui et le cercle. Un defenseur
				// alerte reste au contact, un autre retarde.
				const grip = 0.35 + 0.65 * clamp01(p.attrs.defenseIQ / 100);
				const depth = 1.9 - 1.3 * grip;
				tx = manPlayer.x + (dx / len) * depth;
				ty = manPlayer.y + (dy / len) * depth;
				state = "TRAIL";
			} else if (awayFromBall) {
				// Cote faible : le defenseur rentre d'un pas vers la raquette (aide)
				// sans lacher son homme, au lieu de le suivre passivement. Le deplace-
				// ment est plafonne : un aide, pas un replacement a mi-terrain.
				const towardCenter = view.hoop.x < view.cfg.courtLength / 2 ? 1 : -1;
				const help: Vec2 = {
					x: view.hoop.x + towardCenter * 1.9,
					y: view.hoop.y + (view.ball.y >= view.hoop.y ? 0.9 : -0.9),
				};
				const toHelp = dist({ x: manPlayer.x, y: manPlayer.y }, help);
				const sag = Math.min(0.45, MAX_HELP_SAG_M / Math.max(0.001, toHelp));
				tx = manPlayer.x + (dx / len) * 1.6 + (help.x - manPlayer.x) * sag;
				ty = manPlayer.y + (dy / len) * 1.6 + (help.y - manPlayer.y) * sag;
				state = "HELP";
			} else {
				// DENY (ecran PnR y compris) : entre son homme et le panier attaque.
				// Pour l'homme du POSEUR, cette regle le place naturellement derriere
				// l'ecran : il contient le roll sans logique dediee (v1).
				tx = manPlayer.x + (dx / len) * 1.6;
				ty = manPlayer.y + (dy / len) * 1.6;
				state = "DENY";
			}
			// Jeu de pieds : le defenseur ne se fige pas, il ajuste ses appuis.
			const shuffle = guardingHandler ? 0.5 : 0.9;
			const c = clampToCourt(
				tx + jitter(view.tick, p.pid, 2) * shuffle,
				ty + jitter(view.tick, p.pid, 3) * shuffle,
				view,
			);
			intents.push({ pid: p.pid, x: c.x, y: c.y, state });
		}
	}

	return intents;
};
