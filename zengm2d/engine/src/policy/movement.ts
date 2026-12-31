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
import { helpDepthFactor, pressureFactor } from "../tactics.ts";
import type { MoveIntent, PolicyPlayerView, PolicyView } from "./policy.ts";
import { spaceOf, type OpenSpace } from "./space.ts";

const clampToCourt = (x: number, y: number, view: PolicyView): Vec2 =>
	clampPosition(x, y, view.cfg);

/**
 * Oscillation deterministe et douce : rend le mouvement credible sans RNG.
 *
 * En 1.3.0, 0,45 m sur 5,5 s : trop lente pour fournir des demi-tours, trop
 * large pour ne pas peser sur la distance (le re-tester a 2,2 s faisait
 * exploser acceleration et demi-tours). Depuis 1.14.0 : 0,20 m sur ~3 s —
 * une amplitude plus petite et un rythme plus vif donnent des appuis qui
 * tournent (turn_rate p50 0,34 contre 0,43 reels) sans la distance d'une
 * oscillation large (distance/min 109 contre 103 reels). Le re-essai a
 * 0,14 m / 2,3 s a fait chuter le turn_rate p50 a 0,28 et grimper le p90 a
 * 2,34 : c'est le couple amplitude/periode qui compte, pas l'un des deux.
 *
 * 1.25.0 : 0,20 m -> 0,07 m. A 0,20 m un joueur au repos parcourait 23 m/min
 * (acceleration p95 7 m/s2) pour suivre sa cible oscillante : un jeu de pieds
 * doit rester un ajustement, pas une course. Mesure : 7 m/min et 1,7 m/s2.
 */
const JITTER_AMPLITUDE_M = 0.07;
const jitter = (tick: number, pid: number, phase: number): number =>
	Math.sin((tick + pid * 17 + phase * 31) * 0.035) * JITTER_AMPLITUDE_M;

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
/** Un coupeur par possession : deux coupes enchainees vidaient le perimetre. */
const CUTTERS_PER_POSSESSION = 1;
const CUT_FIRST_S = 1.6;
const CUT_SPACING_S = 4.2;
/** Pres de la fin du plan de possession, on ne relance pas une coupe. */
const CUT_LATE_MARGIN_S = 1.5;
/**
 * Distance max qu'un defenseur cote faible parcourt pour venir en aide (m).
 * Mesure 1.13.0 : 2,6 m de repli vers le point d'aide, ADDITIONNES aux 2,4 m
 * de deny, envoyaient le defenseur du coin a ~1,2 m du cercle : les cinq
 * defenseurs etaient dans un rayon de 8 m du panier dans 86 % des changements
 * de possession, donc la nouvelle attaque repartait d'un paquet. Un pas d'aide
 * suffit : 1,2 m.
 */
const MAX_HELP_SAG_M = 1.2;
/* --------------------------------------------------------- drive courbe */

/**
 * Contournement du defenseur sur la ligne de drive. Si un defenseur se trouve
 * dans le couloir devant le porteur (moins de 3,2 m devant, moins de 1,1 m
 * lateralement), la cible du porteur est decalee du cote oppose jusqu'a 1,4 m :
 * le chemin devient un arc autour du corps au lieu d'une ligne droite qui
 * traverserait le defenseur (separe ensuite par `separateBodies`). Determination
 * pure, sans RNG.
 */
const DRIVE_LOOKAHEAD_M = 3.2;
const DRIVE_LANE_M = 1.1;
const DRIVE_BEND_MAX_M = 1.4;
const driveCurve = (
	view: PolicyView,
	p: { pid: number; team: 0 | 1; x: number; y: number },
	target: Vec2,
): Vec2 => {
	const dx = target.x - p.x;
	const dy = target.y - p.y;
	const tdist = Math.hypot(dx, dy);
	if (tdist < 1.2) {
		return target;
	}
	const ux = dx / tdist;
	const uy = dy / tdist;
	let blockerPerp: number | null = null;
	let blockerProj = Infinity;
	for (const d of view.players) {
		if (!d.onCourt || d.team === p.team || d.pid === p.pid) {
			continue;
		}
		const rx = d.x - p.x;
		const ry = d.y - p.y;
		const proj = rx * ux + ry * uy;
		if (proj < 0.2 || proj > Math.min(DRIVE_LOOKAHEAD_M, tdist)) {
			continue;
		}
		const perp = rx * -uy + ry * ux;
		if (Math.abs(perp) > DRIVE_LANE_M) {
			continue;
		}
		if (proj < blockerProj) {
			blockerProj = proj;
			blockerPerp = perp;
		}
	}
	if (blockerPerp === null) {
		return target;
	}
	const side = blockerPerp >= 0 ? -1 : 1;
	const bend = Math.min(
		DRIVE_BEND_MAX_M,
		0.8 + (DRIVE_LANE_M - Math.abs(blockerPerp)),
	);
	const c = clampToCourt(
		target.x + -uy * side * bend,
		target.y + ux * side * bend,
		view,
	);
	return c;
};

/* ------------------------------------------------- securite sur le tir */

/**
 * Combien de defenseurs percent vers le milieu du terrain pendant le vol du
 * tir ? Les deux hommes dont l'homme est le plus loin du cercle (ailes / tete,
 * spots > 7,5 m) : ce sont les garçons de perimeter qui prennent l'avance de
 * contre-attaque des que la defense recupere le rebond. Regle geometrique
 * pure (pas de RNG) : un defenseur dont l'homme est a son spot loin du cercle
 * vise le point de couloir (mi-terrain, meme y) pendant `ballMode === "shot"`.
 */
const LEAK_OUT_MIN_SPOT_M = 7.5;
const LEAK_OUT_MAX_MAN_OFFSET_M = 1.5;

/* ------------------------------------------------------- profondeur defense */

/**
 * Profondeur du defenseur entre son homme et le panier (m). Mesure 1.13.0 :
 * contention p50 1,34 m contre 2,20 reels (0,61x) — les cinq defenseurs
 * collaient l'attaque au contact (le fix 1.10.0 les a du bon cote, a 1,6 m,
 * puis le plan de possession et les coupes ont tasse le demi-terrain). Ces
 * valeurs ramenent la ligne de defense dans la bande reelle ; elles deplacent
 * aussi les attaquants (moins de corps au contact) et changent donc la
 * calibration — re-mesure 200 matchs obligatoire.
 */
const DENY_DEPTH_M = 2.4;
const CONTEST_DEPTH_PRESSURE_M = 1.3;
const CONTEST_DEPTH_LOOSE_M = 1.75;
const TRAIL_DEPTH_BASE_M = 2.3;
const TRAIL_DEPTH_IQ_SPAN_M = 1.1;
/**
 * Aide cote faible : le defenseur lache plus loin de son homme que le deny
 * (3,6 m vers le panier, + le pas d'aide plafonne). La contention p50 reste
 * tenue par le defenseur du porteur ; c'est la queue p90 (reel 4,61 m) qui a
 * besoin d'un defenseur d'aide vraiment loin de tout attaquant, comme en zone
 * lachee reelle.
 */
const HELP_DEPTH_M = 3.6;
const SWITCH_DEPTH_M = 2.0;
const SWITCH_HANDLER_DEPTH_M = 1.5;
const ICE_DEPTH_M = 1.3;
const ICE_TAG_DEPTH_M = 1.2;

/* -------------------------------------------------------------- transition */

/**
 * Couloirs de transition. Un joueur encore dans SA moitie et loin de son spot
 * (plus de `TRANSITION_MIN_DIST_M`) court d'abord vers un couloir lateral au
 * milieu du terrain, a la hauteur du spot qu'il va occuper, puis rejoint son
 * spot une fois le milieu franchi. Sans ce point de passage, les cinq
 * attaquants partent en paquet du panier qu'ils defendaient et la ligne droite
 * vers un coin ne les ecarte que tard : l'enveloppe des frames de transition
 * etait a ~10 m2 (moteur 1.13.0) contre ~45 en pose.
 * Un coureur axial (tete de raquette, porteur) n'a pas de detour : sa cible
 * est deja au centre.
 */
const TRANSITION_MIN_DIST_M = 8;
/** Le coureur axial (tete de raquette) laisse partir les ailiers avant de monter. */
const TRANSITION_TRAILER_DELAY_S = 1.2;
const transitionLane = (
	view: PolicyView,
	p: { x: number; y: number },
	spot: Vec2,
): Vec2 | null => {
	if (dist(p, spot) <= TRANSITION_MIN_DIST_M) {
		return null;
	}
	const midX = view.cfg.courtLength / 2;
	const dir = view.hoop.x >= midX ? 1 : -1;
	if ((p.x - midX) * dir >= 0) {
		return null;
	}
	const dy = spot.y - view.hoop.y;
	if (Math.abs(dy) < 1.5) {
		return view.possessionElapsed < TRANSITION_TRAILER_DELAY_S
			? { x: p.x, y: p.y }
			: null;
	}
	return { x: midX, y: spot.y };
};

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

export type BallScreenPhase = "walk" | "set" | "hold" | "after";

/** Phase du PnR a un instant de possession ; null = termine (ou pas de plan). */
export const ballScreenPhase = (elapsed: number): BallScreenPhase | null => {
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

const clampUnit = (value: number): number => Math.max(0, Math.min(1, value));

/**
 * Score de selection d'un poseur d'ecran : etre grand ne suffit pas. On pese la
 * taille (surface d'ecran), la mobilite (vitesse + detente), le QI offensif
 * (l'angle et le timing), la finition apres le roll et la proximite au porteur.
 * Deterministe, sans RNG.
 */
const ballScreenScore = (
	p: PolicyPlayerView,
	handler: PolicyPlayerView,
): number => {
	const height = clampUnit((p.attrs.height - 1.8) / 0.35);
	const speed = clampUnit(p.attrs.speed / 100);
	const jumping = clampUnit(p.attrs.jumping / 100);
	const iq = clampUnit(p.attrs.offenseIQ / 100);
	const finishing = clampUnit(p.attrs.insideShooting / 100);
	const proximity = 1 - clampUnit(dist(p, handler) / 8);
	return (
		0.38 * height +
		0.18 * speed +
		0.1 * jumping +
		0.18 * iq +
		0.08 * finishing +
		0.08 * proximity
	);
};

/** Poseur d'ecran sur ballon : designe par le systeme, role roller, sinon score. */
export const pickBallScreenSetter = (
	view: PolicyView,
	handler?: PolicyPlayerView | null,
): PolicyPlayerView | null => {
	const handlerPlayer =
		handler ??
		(view.handlerPid === null
			? null
			: (view.players.find((p) => p.pid === view.handlerPid && p.onCourt) ??
				null));
	if (!handlerPlayer) {
		return null;
	}
	const candidates = view.players.filter(
		(p) => p.onCourt && p.team === view.possession && p.pid !== view.handlerPid,
	);
	const designatedPid =
		view.designatedScreenerPid ??
		candidates.find((p) => view.roles?.[p.pid] === "roller")?.pid ??
		null;
	const designated =
		designatedPid !== null
			? (candidates.find((p) => p.pid === designatedPid) ?? null)
			: null;
	if (designated) {
		return designated;
	}
	if (candidates.length === 0) {
		return null;
	}
	return candidates
		.slice()
		.sort(
			(a, b) =>
				ballScreenScore(b, handlerPlayer) - ballScreenScore(a, handlerPlayer) ||
				a.pid - b.pid,
		)[0]!;
};

export type ScreenCoordination = {
	screenPhase: BallScreenPhase | null;
	screenSetterPid: number | null;
	screenMismatch: "handler" | "roller" | null;
};

const nearestDefenderTo = (
	view: PolicyView,
	p: { x: number; y: number; team: 0 | 1 },
): PolicyPlayerView | null => {
	let nearest: PolicyPlayerView | null = null;
	let best = Infinity;
	for (const d of view.players) {
		if (!d.onCourt || d.team === p.team) {
			continue;
		}
		const dd = dist(d, p);
		if (dd < best) {
			best = dd;
			nearest = d;
		}
	}
	return nearest;
};

/**
 * Etat de coordination du PnR, derive de la geometrie quand le moteur ne l'a pas
 * deja pose dans `view.coordination`. Le mismatch n'existe que lorsque l'ecran
 * est pose (hold/after) sur un switch : avant l'ecran, personne n'a change
 * d'adversaire.
 */
export const screenCoordination = (view: PolicyView): ScreenCoordination => {
	if (!view.ballScreen) {
		return { screenPhase: null, screenSetterPid: null, screenMismatch: null };
	}
	const phase = ballScreenPhase(view.possessionElapsed);
	const setter = pickBallScreenSetter(view);
	const setterPid = setter ? setter.pid : null;
	let mismatch: "handler" | "roller" | null = null;
	if (
		view.ballScreenCoverage === "switch" &&
		(phase === "hold" || phase === "after") &&
		setter
	) {
		const handler = view.players.find(
			(p) => p.pid === view.handlerPid && p.onCourt,
		);
		if (handler) {
			const onHandler = nearestDefenderTo(view, handler);
			const onSetter = nearestDefenderTo(view, setter);
			if (onHandler && onSetter) {
				const rollerDiff = setter.attrs.height - onSetter.attrs.height;
				const handlerDiff = handler.attrs.height - onHandler.attrs.height;
				if (rollerDiff >= 0.04 && rollerDiff > handlerDiff) {
					mismatch = "roller";
				} else if (handlerDiff >= 0.04 && handlerDiff > rollerDiff) {
					mismatch = "handler";
				}
			}
		}
	}
	return {
		screenPhase: phase,
		screenSetterPid: setterPid,
		screenMismatch: mismatch,
	};
};

/**
 * Plan d'ecran sur ballon. L'EXISTENCE du plan est decidee par le moteur au
 * plan de possession (`view.ballScreen`, tire sur le canal "poss") ; ici, tout
 * reste deterministe et calcule sur la geometrie courante, comme l'ecran sans
 * ballon : le poseur choisi par `pickBallScreenSetter` rejoint un point devant
 * le porteur, le porteur double l'epaule la plus ecartee de son defenseur, le
 * poseur roule court, et le defenseur du porteur coule derriere l'ecran (drop).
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
	// Le poseur : choix multicritere (taille, mobilite, QI, finition, proximite),
	// jamais le porteur. Un systeme nomme (ou un role "roller") garde la priorite.
	const setter = pickBallScreenSetter(view, handler);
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
	let point = clampToCourt(
		anchor.x + (dx / len) * BALL_SCREEN_GAP_M,
		anchor.y + (dy / len) * BALL_SCREEN_GAP_M,
		view,
	);
	// Ecran dessine (J8) : si un segment part du porteur, son arrivee devient le
	// point d'ecran (le poseur s'y immobilise).
	const drawnScreen = view.tactic?.screens
		.filter(
			(screen) =>
				(screen.team === null || screen.team === view.possession) &&
				dist(screen.from, handler) <= 3.5,
		)
		.sort(
			(a, b) =>
				dist(a.from, handler) - dist(b.from, handler) ||
				a.to.x - b.to.x ||
				a.to.y - b.to.y,
		)[0];
	if (drawnScreen) {
		point = clampToCourt(drawnScreen.to.x, drawnScreen.to.y, view);
	}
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
	const roleRank = (pid: number): number =>
		view.roles?.[pid] === "cutter" ? 1 : 0;
	const ranked = offense
		.slice()
		.filter((p) => p.pid !== plan?.setterPid && p.pid !== ballSetterPid)
		.sort(
			(a, b) =>
				roleRank(b.pid) - roleRank(a.pid) ||
				b.attrs.speed +
					b.attrs.offenseIQ * 0.5 -
					(a.attrs.speed + a.attrs.offenseIQ * 0.5) ||
				a.pid - b.pid,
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

/** Point courant d'un trace dessine (J8) : segment par segment, t dans [0,1]. */
const pointAlongPolyline = (
	points: Array<{ x: number; y: number }>,
	t: number,
): Vec2 | null => {
	if (points.length < 2) {
		return null;
	}
	const clamped = clamp01(t);
	let total = 0;
	const lengths: number[] = [];
	for (let i = 1; i < points.length; i++) {
		const len = dist(points[i - 1], points[i]);
		lengths.push(len);
		total += len;
	}
	if (total <= 1e-6) {
		return points[0];
	}
	let remaining = clamped * total;
	for (let i = 0; i < lengths.length; i++) {
		if (remaining <= lengths[i] || i === lengths.length - 1) {
			const ratio = lengths[i] > 1e-6 ? Math.min(1, remaining / lengths[i]) : 0;
			return {
				x: points[i].x + (points[i + 1].x - points[i].x) * ratio,
				y: points[i].y + (points[i + 1].y - points[i].y) * ratio,
			};
		}
		remaining -= lengths[i];
	}
	return points[points.length - 1];
};

/**
 * Courses dessinees (J8) : attribue chaque trace a un attaquant (pid explicite
 * s'il y en a un, sinon le spot le plus proche du depart, dans 3,5 m), sans
 * jamais attribuer deux fois le meme trace. Deterministe (tri par pid).
 */
const drawnRunsFor = (
	view: PolicyView,
): Map<number, { x: number; y: number }[]> => {
	const out = new Map<number, { x: number; y: number }[]>();
	const runs = view.tactic?.runs;
	if (!runs || runs.length === 0) {
		return out;
	}
	const usable = runs.filter(
		(run) =>
			(run.team === null || run.team === view.possession) &&
			run.points.length >= 2,
	);
	if (usable.length === 0) {
		return out;
	}
	const offense = view.players
		.filter(
			(p) =>
				p.onCourt && p.team === view.possession && p.pid !== view.handlerPid,
		)
		.slice()
		.sort((a, b) => a.pid - b.pid);
	const used = new Set<number>();
	// 1. pid explicite (un pid de joueur, pas un index de spot).
	for (let ri = 0; ri < usable.length; ri++) {
		const run = usable[ri];
		const pid = run.pid === null ? NaN : Number(run.pid);
		if (
			Number.isInteger(pid) &&
			offense.some((p) => p.pid === pid) &&
			!out.has(pid)
		) {
			out.set(pid, run.points);
			used.add(ri);
		}
	}
	// 2. traces anonymes : au spot le plus proche du depart (<= 3,5 m).
	for (const player of offense) {
		if (out.has(player.pid)) {
			continue;
		}
		const base = view.spotAssignments[player.pid] ?? {
			x: player.x,
			y: player.y,
		};
		let bestIndex = -1;
		let bestDistance = 3.5;
		for (let ri = 0; ri < usable.length; ri++) {
			if (used.has(ri)) {
				continue;
			}
			const d = dist(usable[ri].points[0], base);
			if (d <= bestDistance) {
				bestDistance = d;
				bestIndex = ri;
			}
		}
		if (bestIndex >= 0) {
			out.set(player.pid, usable[bestIndex].points);
			used.add(bestIndex);
		}
	}
	return out;
};

/** Un defenseur sur le trace fait devier la course (intention, pas obligation). */
const RUN_AVOID_RADIUS_M = 1.2;
const RUN_AVOID_BEND_M = 0.9;
const adaptRunPoint = (
	view: PolicyView,
	runner: PolicyPlayerView,
	point: Vec2,
): Vec2 => {
	let nearest: PolicyPlayerView | null = null;
	let best = Infinity;
	for (const d of view.players) {
		if (!d.onCourt || d.team === runner.team) {
			continue;
		}
		const dd = dist(d, point);
		if (dd < best) {
			best = dd;
			nearest = d;
		}
	}
	if (!nearest || best > RUN_AVOID_RADIUS_M) {
		return point;
	}
	const ux = point.x - runner.x;
	const uy = point.y - runner.y;
	const len = Math.hypot(ux, uy);
	if (len < 0.1) {
		return point;
	}
	const perpX = -uy / len;
	const perpY = ux / len;
	const side =
		(nearest.x - point.x) * perpX + (nearest.y - point.y) * perpY >= 0 ? -1 : 1;
	const bend = Math.min(RUN_AVOID_BEND_M, 0.4 + (RUN_AVOID_RADIUS_M - best));
	return clampToCourt(
		point.x + perpX * side * bend,
		point.y + perpY * side * bend,
		view,
	);
};

/**
 * Leger lacet de course : un joueur qui couvre plusieurs metres ne suit pas une
 * corde parfaite. Deterministe (sin de tick, pid), perpendiculaire a la
 * trajectoire, proportionnel a la distance restante (plafonne a 0,45 m). Sert
 * la lecture du mouvement et le turn_rate de la porte cinematique ; a l'arret
 * (cible proche) il s'eteint, donc aucun jitter parasite.
 */
const runSway = (
	view: PolicyView,
	p: { pid: number; x: number; y: number },
	target: Vec2,
	state: string,
): Vec2 => {
	if (
		state === "SCREEN" ||
		state === "SWITCH" ||
		state === "ICE" ||
		state === "TAG" ||
		(state === "HANDLER" && view.transition?.fastBreak === true)
	) {
		return target;
	}
	const dx = target.x - p.x;
	const dy = target.y - p.y;
	const len = Math.hypot(dx, dy);
	if (len < 1.5) {
		return target;
	}
	const amplitude = Math.min(0.85, len * 0.27);
	const wave = Math.sin((view.tick + p.pid * 29) * 0.035);
	const perpX = -dy / len;
	const perpY = dx / len;
	return clampToCourt(
		target.x + perpX * amplitude * wave,
		target.y + perpY * amplitude * wave,
		view,
	);
};

/**
 * Cible de 1v1 : le porteur attaque le cote oppose a son defenseur direct
 * (pas le corps du defenseur), avec une amplitude proportionnelle a son
 * avantage de dribble. Recalcule a chaque rafraichissement : le defenseur
 * bouge, le porteur reactive — dribble de creation d'espace. Deterministe.
 */
const isolationSpaceTarget = (
	view: PolicyView,
	p: PolicyPlayerView,
	base: Vec2,
	space: OpenSpace,
): Vec2 => {
	const dx = view.hoop.x - p.x;
	const dy = view.hoop.y - p.y;
	const len = Math.hypot(dx, dy) || 1;
	const fx = dx / len;
	const fy = dy / len;
	const perpX = -fy;
	const perpY = fx;
	let defender: PolicyPlayerView | null = null;
	let nearest = Infinity;
	for (const d of view.players) {
		if (!d.onCourt || d.team === p.team) {
			continue;
		}
		const dd = dist(d, p);
		if (dd < nearest) {
			nearest = dd;
			defender = d;
		}
	}
	let side = 1;
	if (defender) {
		const lateral = (defender.x - p.x) * perpX + (defender.y - p.y) * perpY;
		if (Math.abs(lateral) > 0.15) {
			side = lateral >= 0 ? -1 : 1;
		} else {
			// Defenseur pile devant : on prend le cote qui eloigne du centre
			// de l'aide (cote faible) ; a defaut, le cote du milieu de terrain.
			let helpLateral = 0;
			let helpNearest = Infinity;
			for (const d of view.players) {
				if (!d.onCourt || d.team === p.team || d.pid === defender.pid) {
					continue;
				}
				const dd = dist(d, p);
				if (dd < helpNearest && dd <= 6) {
					helpNearest = dd;
					helpLateral = (d.x - p.x) * perpX + (d.y - p.y) * perpY;
				}
			}
			if (Math.abs(helpLateral) > 0.2) {
				side = helpLateral >= 0 ? -1 : 1;
			} else {
				const center = view.cfg.courtWidth / 2;
				side = (center - p.y) * perpY >= 0 ? 1 : -1;
			}
		}
	}
	const advantage = Math.max(0, Math.min(1, space.isolationAdvantage / 60));
	// Creation d'espace : on reste ancré sur la cible de spacing et on decale
	// lateralement (le defenseur est elimine d'un cote), avec un pas leger vers
	// le panier. On ne court pas vers le cercle a chaque rafraichissement :
	// c'est le boulevard qui autorise l'attaque du cercle.
	const forward = 0.35 + 0.45 * advantage;
	const lateral = 1.15 + 0.95 * advantage;
	return clampToCourt(
		base.x + perpX * side * lateral + fx * forward,
		base.y + perpY * side * lateral + fy * forward,
		view,
	);
};

export const computeMoveIntents = (view: PolicyView): MoveIntent[] => {
	const intents: MoveIntent[] = [];
	// Tactiques defensives (moteur 1.18.0) : facteurs exactement 1 si neutres.
	const helpFactor =
		view.defenseHelp !== undefined ? helpDepthFactor(view.defenseHelp) : 1;
	const pressure =
		view.defensePressure !== undefined
			? pressureFactor(view.defensePressure)
			: 1;
	const offense = view.possession;
	const players = view.players;
	// Contre-attaque : pas d'ecran ni de coupe planifies, le porteur attaque le
	// cercle et les autres courent dans les couloirs.
	const fastBreak = view.transition?.fastBreak === true;
	const space = spaceOf(view);
	// PnR : si la possession a planifie un ecran sur ballon, il REMPLACE l'ecran
	// sans ballon (une possession, une action centrale lisible).
	const ballPlan = fastBreak ? null : ballScreenPlan(view, view.handlerPid);
	const ballStage =
		ballPlan === null ? null : ballScreenPhase(view.possessionElapsed);
	const plan =
		fastBreak || ballPlan !== null ? null : screenPlan(view, view.handlerPid);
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
	const schedule = fastBreak
		? new Map<number, number>()
		: cutSchedule(view, view.handlerPid, plan, ballPlan?.setterPid ?? null);
	const cutAmount = new Map<number, number>();
	if (schedule.size > 0) {
		// Deja du monde dans la raquette : on n'y envoie pas tout le monde.
		const inLane = players.filter(
			(p) =>
				p.onCourt && p.team === offense && dist(p, view.hoop) < LANE_RADIUS,
		).length;
		const laneDefenders = players.filter(
			(p) =>
				p.onCourt && p.team !== offense && dist(p, view.hoop) < LANE_RADIUS,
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
			if (inLane + alreadyCutting >= LANE_LIMIT || laneDefenders >= 2) {
				continue;
			}
			cutAmount.set(pid, progress);
		}
	}

	// Dessins tactiques (J8) : courses hors ballon et trace de dribble du porteur.
	const drawnRuns = drawnRunsFor(view);
	const offenseTactic = view.tactic;
	const drawnDribble =
		offenseTactic?.dribbles.find((d) => d.team === null || d.team === offense)
			?.points ?? null;
	const drawnProgress =
		view.plannedShotAt > 0
			? clamp01(view.possessionElapsed / view.plannedShotAt)
			: 0;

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
			if (state === "SPOT" && spot) {
				const lane = transitionLane(view, p, spot);
				if (lane) {
					target = lane;
				}
			}
			// Course dessinee (J8) : suit le trace a la meme horloge que le plan.
			const drawnRun = drawnRuns.get(p.pid);
			if (drawnRun && state === "SPOT") {
				const point = pointAlongPolyline(drawnRun, drawnProgress);
				if (point) {
					target = adaptRunPoint(view, p, point);
					state = "CUT";
					wobble = 0;
				}
			}
			if (isHandler && state === "HANDLER" && !ballDrive) {
				const drawnPoint = drawnDribble
					? pointAlongPolyline(drawnDribble, drawnProgress)
					: null;
				const ballHandling = p.attrs.ballHandling ?? 50;
				const isolationDrive =
					!fastBreak &&
					space.isolation &&
					ballHandling >= 55 &&
					space.isolationAdvantage > 0;
				if (fastBreak || space.boulevard) {
					// Contre-attaque ou boulevard : le porteur attaque le cercle
					// (point devant l'arceau), pas sa tache de spacing sur l'arc.
					const towardCenter = view.hoop.x < view.cfg.courtLength / 2 ? 1 : -1;
					target = driveCurve(view, p, {
						x: view.hoop.x + towardCenter * 0.9,
						y: view.hoop.y,
					});
					wobble = 0;
				} else if (drawnPoint) {
					target = drawnPoint;
					wobble = 0;
				} else if (isolationDrive) {
					target = driveCurve(
						view,
						p,
						isolationSpaceTarget(view, p, target, space),
					);
					wobble = 0;
				} else {
					target = driveCurve(view, p, target);
				}
			}

			// Le porteur presse quand le shot clock s'epuise.
			const urgency = view.shotClock < 6 ? 1.35 : 1;
			const amplitude = isHandler ? wobble * 0.7 * urgency : wobble;
			const swayed = runSway(view, p, target, state);
			const jx = amplitude * jitter(view.tick, p.pid, 0);
			const jy = amplitude * jitter(view.tick, p.pid, 1);
			const c = clampToCourt(swayed.x + jx, swayed.y + jy, view);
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
			const manSpot = view.spotAssignments[manPlayer.pid];
			const leakOut =
				view.ballMode === "shot" &&
				!guardingHandler &&
				manSpot !== undefined &&
				dist(manPlayer, manSpot) < LEAK_OUT_MAX_MAN_OFFSET_M &&
				dist(manSpot, view.hoop) > LEAK_OUT_MIN_SPOT_M;
			const manCutting = cutAmount.get(manPlayer.pid) ?? 0;
			// Aide contextuelle : on n'aide pas seulement parce que son homme est
			// loin du ballon, mais selon la menace reelle du porteur sur le cercle.
			const handlerNowForHelp =
				view.handlerPid === null
					? null
					: (players.find((q) => q.pid === view.handlerPid && q.onCourt) ??
						null);
			const handlerHoopDist = handlerNowForHelp
				? dist(handlerNowForHelp, view.hoop)
				: 12;
			const ballThreat = clamp01((8 - handlerHoopDist) / 4);
			const helpScale = 1.3 + 1.25 * ballThreat;
			const awayFromBall =
				dist(manPlayer, view.ball) > 4.5 &&
				helpScale > 1.3 &&
				view.ballMode !== "shot";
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
				tx = setterPlayer.x + (sx / sl) * SWITCH_DEPTH_M;
				ty = setterPlayer.y + (sy / sl) * SWITCH_DEPTH_M;
				state = "SWITCH";
			} else if (guardingSetter && switchNow && handlerNow) {
				// ... et l'homme du poseur herite du PORTEUR : le petit se retrouve
				// sur le grand, d'ou le post-up bas que l'attaque peut chercher.
				const hx = view.hoop.x - handlerNow.x;
				const hy = view.hoop.y - handlerNow.y;
				const hl = Math.hypot(hx, hy) || 1;
				tx = handlerNow.x + (hx / hl) * SWITCH_HANDLER_DEPTH_M;
				ty = handlerNow.y + (hy / hl) * SWITCH_HANDLER_DEPTH_M;
				state = "SWITCH";
			} else if (guardingHandler && coverage === "ice") {
				// ICE : denial axial, drive renvoye vers la ligne de fond.
				const towardMiddle = manPlayer.y <= view.cfg.courtWidth / 2 ? 1 : -1;
				tx = manPlayer.x + (dx / len) * ICE_DEPTH_M;
				ty = manPlayer.y + towardMiddle * BALL_SCREEN_ICE_DENY_M;
				state = "ICE";
			} else if (guardingSetter && coverage === "ice") {
				// Le grand tient le roll de tres pres : sous ICE, personne d'autre ne
				// viendra gener le porteur a l'interieur.
				const rx = view.hoop.x - manPlayer.x;
				const ry = view.hoop.y - manPlayer.y;
				const rl = Math.hypot(rx, ry) || 1;
				tx = manPlayer.x + (rx / rl) * ICE_TAG_DEPTH_M;
				ty = manPlayer.y + (ry / rl) * ICE_TAG_DEPTH_M;
				state = "TAG";
			} else if (guardingHandler && ballPlan && ballStage !== null) {
				// DROP (couverture historique du moteur, reste le defaut) : on ne
				// franchit pas l'ecran, on coule derriere, sur la ligne de drive
				// ACTUELLE du porteur. La profondeur suit sa progression et le roll
				// reste couvert par le deny du poseur (cote panier depuis 1.10.0).
				// Un point fige ne suivait ni le drive ni l'evolution du roll.
				const hx = handlerNow ? handlerNow.x : manPlayer.x;
				const hy = handlerNow ? handlerNow.y : manPlayer.y;
				const ddx = view.hoop.x - hx;
				const ddy = view.hoop.y - hy;
				const dlen = Math.hypot(ddx, ddy) || 1;
				const dropReach = Math.max(
					0,
					Math.min(
						BALL_SCREEN_GAP_M + BALL_SCREEN_DROP_M,
						dlen - BALL_SCREEN_ROLL_RIM_M,
					),
				);
				tx = hx + (ddx / dlen) * dropReach;
				ty = hy + (ddy / dlen) * dropReach;
				state = "DROP";
			} else if (guardingHandler) {
				const depth =
					(view.contest > 0.5
						? CONTEST_DEPTH_PRESSURE_M
						: CONTEST_DEPTH_LOOSE_M) * pressure;
				tx = manPlayer.x + (dx / len) * depth;
				ty = manPlayer.y + (dy / len) * depth;
				state = "CONTEST";
			} else if (manCutting > 0.15) {
				// Il coupe : on le talonne entre lui et le cercle. Un defenseur
				// alerte reste au contact, un autre retarde.
				const grip = 0.35 + 0.65 * clamp01(p.attrs.defenseIQ / 100);
				const depth =
					(TRAIL_DEPTH_BASE_M - TRAIL_DEPTH_IQ_SPAN_M * grip) * pressure;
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
				const sag = Math.min(
					0.45,
					(MAX_HELP_SAG_M * helpScale * helpFactor) / Math.max(0.001, toHelp),
				);
				tx =
					manPlayer.x +
					(dx / len) * (HELP_DEPTH_M * helpFactor) +
					(help.x - manPlayer.x) * sag;
				ty =
					manPlayer.y +
					(dy / len) * (HELP_DEPTH_M * helpFactor) +
					(help.y - manPlayer.y) * sag;
				state = "HELP";
			} else {
				// DENY (ecran PnR y compris) : entre son homme et le panier attaque.
				// Pour l'homme du POSEUR, cette regle le place naturellement derriere
				// l'ecran : il contient le roll sans logique dediee (v1).
				tx = manPlayer.x + (dx / len) * (DENY_DEPTH_M * pressure);
				ty = manPlayer.y + (dy / len) * (DENY_DEPTH_M * pressure);
				state = "DENY";
			}
			const dropBreak = view.ballMode === "drop" && manSpot !== undefined;
			if (dropBreak && manSpot) {
				// Panier marque : pendant la chute au filet, la defense qui va
				// prendre le ballon part deja vers les couloirs de transition, a
				// la hauteur des spots de ses hommes. Sans cette anticipation, les
				// cinq joueurs ne bougeaient qu'apres la remise en jeu.
				tx = view.cfg.courtLength / 2;
				ty = manSpot.y;
				state = "SAFETY";
			} else if (leakOut && manSpot) {
				// Securite sur tir : on part vers le milieu, a la hauteur du spot.
				tx = view.cfg.courtLength / 2;
				ty = manSpot.y;
				state = "SAFETY";
			}
			// Jeu de pieds : le defenseur ne se fige pas, il ajuste ses appuis.
			const shuffle = guardingHandler ? 0.5 : 0.9;
			const swayed = runSway(view, p, { x: tx, y: ty }, state);
			const c = clampToCourt(
				swayed.x + jitter(view.tick, p.pid, 2) * shuffle,
				swayed.y + jitter(view.tick, p.pid, 3) * shuffle,
				view,
			);
			intents.push({ pid: p.pid, x: c.x, y: c.y, state });
		}
	}

	return intents;
};
