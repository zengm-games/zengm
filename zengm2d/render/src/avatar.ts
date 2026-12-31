/**
 * Pose animee des joueurs — couche rendu uniquement.
 *
 * Le moteur publie position, vitesse et reserve d'effort (`TrajectoryPlayer`) ;
 * ce module en derive ce qui se dessine (cap, foulée, appui, dribble, tassement).
 * Rien d'ici ne retourne dans la simulation : animer, c'est lire des frames,
 * jamais les influencer (voir reports/live-view-fix.md §5).
 *
 * Tout se mesure en secondes de JEU (delta de tick / ticksPerSecond), jamais en
 * temps mural : a 8x la foulée s'accelere avec le match au lieu de glisser.
 */
import { fatigueDepletion } from "../../engine/src/attributes.ts";

/** En dessous de cette vitesse le joueur est plante (m/s). */
export const STOP_SPEED = 0.35;
/** Vitesse de reference ou la foulée est considered maximale (m/s). */
export const SPRINT_SPEED = 7;

/** Constante de temps de rotation du cap (s de jeu) : on ne pivote pas instantanement. */
const HEADING_TAU = 0.11;
/** Constante de temps du filtre d'acceleration (s de jeu). */
const ACCEL_TAU = 0.16;
/**
 * Au-dela de cet ecart entre la vitesse et l'orientation du corps, le joueur
 * glisse ou recule : il garde son buste vers son objectif (ballon, panier)
 * au lieu de tourner le dos — un defenseur qui slide regarde le ballon.
 */
const FACE_STRAFE_ANGLE = (75 * Math.PI) / 180;
/** Acceleration donnant une inclinaison a fond (m/s^2). */
const ACCEL_REF = 4.2;
/** Longueur de pas modele (m) : s'allonge avec la vitesse. */
const STEP_LEN_BASE = 0.85;
const STEP_LEN_SLOPE = 0.32;
/** Respiration du joueur plante (Hz de temps de jeu). */
const IDLE_BREATH_HZ = 0.28;
/** Amplitudes, en fraction du rayon de dessin. */
const STRIDE_REACH = 0.62;
const BOB_AMPLITUDE = 0.05;
/**
 * Ballon porte : position dans le repere du porteur (m). Le dribble doit se
 * lire sans faire "sauter" le ballon au-dessus du jeton : rebond bas et lateral
 * (z 0,05 -> 0,78 m, ~0,6 m a cote du corps), cadence liee a la course.
 */
const BALL_HAND_FORWARD = 0.36;
const BALL_HAND_SIDE = 0.62;
const BALL_DRIBBLE_LOW = 0.05;
const BALL_DRIBBLE_HIGH = 0.78;
/** Main du porteur dans le repere du cap, en fraction de rayon de dessin. */
const HAND_BALL_FORWARD = 0.58;
const HAND_BALL_SIDE = 0.64;
/** Dribble : cadence au sol (Hz de temps de jeu), acceleree par la course. */
const DRIBBLE_BASE_HZ = 1.05;
const DRIBBLE_SLOPE_HZ = 0.45;
/** Au-dela de ce pas de temps on considere qu'il y a eu un saut (seek, rembobinage). */
const MAX_STEP_SECONDS = 1;

/**
 * Fatigue. Ces coefficients ne reglent QUE le dessine : la simulation a deja
 * applique sa penalite (`physics.fatigueMultiplier`, `shooting.FATIGUE_SHOOT_PENALTY`)
 * et rien d'ici ne redescend dans le match. La forme de la courbe est partagee
 * avec le moteur (`attributes.fatigueDepletion`) pour que l'oeil et le modele
 * racontent la meme chose : presque rien tant qu'il reste de la reserve, tout en
 * bas de plage.
 */
const FATIGUE_STRIDE_REACH_LOSS = 0.3;
const FATIGUE_STRIDE_FREQ_LOSS = 0.22;
const FATIGUE_BOB_LOSS = 0.55;
const FATIGUE_BREATH_GAIN = 2.2;
const FATIGUE_BREATH_RATE_GAIN = 1.8;
/** Tassement du torse vers l'avant, en units de `lean` (-1..1). */
const FATIGUE_LEAN_BIAS = 0.3;

export type PoseSample = {
	x: number;
	y: number;
	vx: number;
	vy: number;
	/** Ce que regarde un joueur plante (position de la balle en general). */
	focusX?: number;
	focusY?: number;
	/** Le joueur tient le ballon. */
	handling?: boolean;
	/**
	 * Reserve d'effort [0..100] publiee par le moteur. Optionnelle : les
	 * trajectoires enregistrees avant que cette case existe ne la portent pas, et
	 * un joueur dont on ignore la fatigue doit se dessiner frais, pas casse.
	 */
	stamina?: number;
	/** Telemetrie moteur optionnelle : geste en cours (tir, passe, reception). */
	action?: "SHOOT" | "PASS" | "RECEIVE" | "REBOUND" | "FREE_THROW";
	actionProgress?: number;
	/** Type du tir en cours (`SHOOT`), pour differencier layup / jumper / 3 pts. */
	shotType?: string;
	/** Hauteur de saut publiee par le moteur (m). */
	jumpZ?: number;
	/** Orientation du corps (radians) ; absente = suit la vitesse. */
	facing?: number;
	/** Role moteur (SPOT, CONTEST, SCREEN...) : pilote la posture (stance). */
	state?: string;
};

export type AvatarPose = {
	/** Vitesse instantanee (m/s). */
	speed: number;
	/** Cap en radians, 0 = +x (vers la droite du terrain). */
	heading: number;
	/** -1 = freine des pieds, +1 = pousse en avant : allonge ou tasse le torse. */
	lean: number;
	/** 0 = plante, 1 = sprint. */
	duty: number;
	/** Phase du cycle de foulee, 0..1. */
	stride: number;
	/** Decalage avant/arriere des appuis, fraction de rayon (+ = vers l'avant du cap). */
	footL: number;
	footR: number;
	/** Monte du buste dans le cycle, fraction de rayon. */
	bob: number;
	/** Le joueur tient le ballon. */
	handling: boolean;
	/** Geste en cours (telemetrie) : tir, passe, lancer franc, ou aucun. */
	gesture: "none" | "shoot" | "pass" | "receive" | "rebound" | "freeThrow";
	/** Avancement du geste [0..1]. */
	gesturePhase: number;
	/** Hauteur du saut en fraction de rayon [0..1]. */
	jump: number;
	/** Posture de role [0..1] : 0 course/neutre, 1 ecran ou defense large. */
	stance: number;
	/** Mains dans le repere du cap (f = avant, s = lateral), fraction de rayon. */
	handL: { f: number; s: number };
	handR: { f: number; s: number };
	/** Ballon porte : position monde (m) et hauteur (m) ; null sinon. */
	ball: { x: number; y: number; z: number } | null;
};

const clamp = (value: number, min: number, max: number): number =>
	Math.max(min, Math.min(max, value));

/** Difference angulaire ramenée dans (-pi, pi] : un cap qui tourne ne fait pas le tour. */
export const angleDelta = (from: number, to: number): number => {
	let delta = (to - from) % (Math.PI * 2);
	if (delta > Math.PI) {
		delta -= Math.PI * 2;
	} else if (delta < -Math.PI) {
		delta += Math.PI * 2;
	}
	return delta;
};

export const normalizeAngle = (angle: number): number => {
	const wrapped = angle % (Math.PI * 2);
	return wrapped < -Math.PI
		? wrapped + Math.PI * 2
		: wrapped > Math.PI
			? wrapped - Math.PI * 2
			: wrapped;
};

/** Pas par seconde pour une vitesse donnee ; 0 quand le joueur est plante. */
export const strideFrequency = (speed: number): number =>
	speed <= STOP_SPEED ? 0 : speed / (STEP_LEN_BASE + STEP_LEN_SLOPE * speed);

/**
 * Ce que le role en cours impose au dessine. Une seule table pour les trois
 * consumers de la pose (repli Canvas, renderer Pixi, demo Pixi) : la grammaire
 * visuelle ne doit pas pouvoir diverger d'un renderer a l'autre.
 *
 * Le moteur publie deja `state` dans chaque frame — huit roles vivants (SPOT,
 * HANDLER, CUT, SCREEN, CONTEST, DENY, TRAIL, HELP) plus IDLE avant le premier
 * plan de deplacement. Rien n'en rendait compte a l'ecran : un poseur d'ecran,
 * une coupe et un defenseur qui talonnent se dessinaient pareil.
 */
export type RoleVisual = {
	/** Anneau de pression defensive : 1 = il conteste le tir, 0 = neutre. */
	outline: number;
	/** Halo du poseur d'etabli : un obstacle fixe doit se lire de dessus. */
	halo: boolean;
	/** Trainee du deplacement sans ballon : 1 = coupe franche. */
	trail: number;
};

const NEUTRAL: RoleVisual = { outline: 0, halo: false, trail: 0 };

const ROLE_VISUALS: Record<string, RoleVisual> = {
	CONTEST: { outline: 1, halo: false, trail: 0 },
	DENY: { outline: 0.62, halo: false, trail: 0 },
	TRAIL: { outline: 0.38, halo: false, trail: 0 },
	HELP: { outline: 0.22, halo: false, trail: 0 },
	// Couvertures sur ecran (moteur 1.12.0) : la defense CHOISIT, donc ca doit se
	// lire. Sans ces grades, drop / switch / glace rendraient identiquement neutre
	// et la decision defensive serait invisible a l'oeil — le role de cette grammaire
	// etant d'etre le seul lieu que les trois voies de rendu consomment.
	DROP: { outline: 0.5, halo: false, trail: 0 },
	SWITCH: { outline: 0.78, halo: false, trail: 0 },
	ICE: { outline: 0.7, halo: false, trail: 0 },
	TAG: { outline: 0.45, halo: false, trail: 0 },
	SCREEN: { outline: 0, halo: true, trail: 0 },
	CUT: { outline: 0, halo: false, trail: 1 },
	SPOT: NEUTRAL,
	HANDLER: NEUTRAL,
	IDLE: NEUTRAL,
};

export const roleVisual = (state: string | undefined): RoleVisual =>
	ROLE_VISUALS[state ?? ""] ?? NEUTRAL;

type Joint = {
	heading: number;
	speed: number;
	accel: number;
	stride: number;
	breath: number;
	dribble: number;
	pose: AvatarPose;
};

/**
 * Un animator par scene : il porte la memoire du mouvement (cap lisse, phases).
 * Deterministe pour une meme suite d'echantillons.
 */
export class AvatarAnimator {
	private joints = new Map<number, Joint>();

	/** Oublie l'histoire d'un joueur (entree en jeu) ou de tous (seek, rejeu). */
	reset(pid?: number): void {
		if (pid === undefined) {
			this.joints.clear();
		} else {
			this.joints.delete(pid);
		}
	}

	/** Libere la memoire des joueurs qui ne sont plus sur le terrain (remplacement). */
	prune(activePids: Iterable<number>): void {
		const active = new Set(activePids);
		for (const pid of [...this.joints.keys()]) {
			if (!active.has(pid)) {
				this.joints.delete(pid);
			}
		}
	}

	/**
	 * Avance la pose d'un joueur de `dt` secondes de jeu. Un `dt` nul ou negatif
	 * (image redessinee, pause) et un saut temporel renvoient la pose precedente
	 * sans faire avancer le temps : pas de division par zero, pas de foulée teleportee.
	 */
	update(pid: number, sample: PoseSample, dt: number): AvatarPose {
		const previous = this.joints.get(pid);
		// Un pas de temps nul (image redessinee, pause) ou immense (seek, remise en
		// arriere) ne fait pas avancer la pose : sans division par dt.
		const step = dt > 0 && dt <= MAX_STEP_SECONDS ? dt : 0;
		if (previous && step === 0) {
			return previous.pose;
		}

		const speed = Math.hypot(sample.vx, sample.vy);
		const moving = speed > STOP_SPEED;
		const focus =
			sample.focusX !== undefined && sample.focusY !== undefined
				? Math.atan2(sample.focusY - sample.y, sample.focusX - sample.x)
				: null;
		const moveHeading = Math.atan2(sample.vy, sample.vx);
		const face = sample.facing;
		const heading = moving
			? face !== undefined &&
				Math.abs(angleDelta(moveHeading, face)) > FACE_STRAFE_ANGLE
				? face
				: moveHeading
			: (face ?? focus ?? (previous ? previous.heading : 0));
		const joint: Joint = previous ?? {
			heading,
			speed,
			accel: 0,
			stride: 0,
			breath: 0,
			dribble: 0,
			pose: {
				speed,
				heading,
				lean: 0,
				duty: 0,
				stride: 0,
				footL: 0,
				footR: 0,
				bob: 0,
				handling: sample.handling === true,
				gesture: "none",
				gesturePhase: 0,
				jump: 0,
				stance: 0,
				handL: { f: 0, s: -0.42 },
				handR: { f: 0, s: 0.42 },
				ball: null,
			},
		};

		// Cap : suit la vitesse en course ; quand le moteur publie une orientation
		// (`facing`), un slalom/backpedal > 75 deg la conserve (buste vers le
		// ballon ou le panier). A l'arret sans `facing` : on regarde la balle, sauf
		// le porteur, qui reste tourne vers le panier qu'il attaque.
		const target = moving
			? face !== undefined &&
				Math.abs(angleDelta(moveHeading, face)) > FACE_STRAFE_ANGLE
				? face
				: moveHeading
			: face !== undefined
				? face
				: sample.handling === true || focus === null
					? joint.heading
					: focus;
		const turn = 1 - Math.exp(-step / HEADING_TAU);
		joint.heading = normalizeAngle(
			joint.heading + angleDelta(joint.heading, target) * turn,
		);

		// Acceleration tangentielle filtree : c'est elle qui incline le torse.
		const rawAccel =
			step > 0 ? clamp((speed - joint.speed) / step, -25, 25) : 0;
		joint.accel += (rawAccel - joint.accel) * (1 - Math.exp(-step / ACCEL_TAU));
		joint.speed = speed;
		// Part de performance emportee par la fatigue — meme courbe que dans le
		// moteur, pour que l'oeil ne raconte pas une autre histoire que le match.
		const tired = fatigueDepletion(sample.stamina ?? 100);
		// Un joueur vide se tasse : le torse part en avant meme a vitesse constante.
		const lean = clamp(
			joint.accel / ACCEL_REF + FATIGUE_LEAN_BIAS * tired,
			-1,
			1,
		);

		// Foulée : le rythme suit la vitesse, donc les appuis parcourent a peu pres
		// la distance reelle — un joueur ne glisse pas sur le parquet. La fatigue
		// raccourcit et ralentit l'appui, et amortit le monte-du-corps.
		const duty = clamp(
			(speed - STOP_SPEED) / (SPRINT_SPEED - STOP_SPEED),
			0,
			1,
		);
		joint.breath =
			(joint.breath +
				step * IDLE_BREATH_HZ * (1 + FATIGUE_BREATH_RATE_GAIN * tired)) %
			1;
		joint.stride =
			(joint.stride +
				step *
					strideFrequency(speed) *
					(1 - FATIGUE_STRIDE_FREQ_LOSS * tired)) %
			1;
		const wave = Math.sin(joint.stride * Math.PI * 2);
		const reach =
			STRIDE_REACH *
			(0.25 + 0.75 * duty) *
			(1 - FATIGUE_STRIDE_REACH_LOSS * tired);
		const bob =
			duty > 0
				? Math.sin(joint.stride * Math.PI * 4) *
					BOB_AMPLITUDE *
					duty *
					(1 - FATIGUE_BOB_LOSS * tired)
				: Math.sin(joint.breath * Math.PI * 2) *
					BOB_AMPLITUDE *
					(0.35 + FATIGUE_BREATH_GAIN * tired);

		// Ballon porte : dans la main du porteur, qui rebondit au sol.
		let ball: AvatarPose["ball"] = null;
		if (sample.handling === true) {
			// Cadence liee a la course : lent a l'arret, ~2 Hz en sprint.
			const dribbleHz =
				DRIBBLE_BASE_HZ + DRIBBLE_SLOPE_HZ * strideFrequency(speed);
			joint.dribble = (joint.dribble + step * dribbleHz) % 1;
			const cos = Math.cos(joint.heading);
			const sin = Math.sin(joint.heading);
			// Parabole de rebond (contact net au sol, sommet arrondi) plutot que
			// |sin| : le ballon monte et retombe comme une balle.
			const p = joint.dribble;
			const bounce = 4 * p * (1 - p);
			// Au sol le ballon revient pres du corps, en haut il s'ecarte vers la
			// main : trajectoire lisible sans survoler le jeton.
			const forward = BALL_HAND_FORWARD * (0.7 + 0.3 * bounce);
			const side = BALL_HAND_SIDE * (0.72 + 0.28 * bounce);
			ball = {
				x: sample.x + cos * forward - sin * side,
				y: sample.y + sin * forward + cos * side,
				z: BALL_DRIBBLE_LOW + (BALL_DRIBBLE_HIGH - BALL_DRIBBLE_LOW) * bounce,
			};
		} else {
			joint.dribble = 0;
		}

		// Geste et mains : le squelette se lit d'abord par les bras. Un tireur
		// monte les deux mains au-dessus de la tete, un passeur tend les bras vers
		// l'avant, un porteur tient le ballon cote fort ; en course les bras
		// balancent a contre-sens des appuis.
		let gesture: AvatarPose["gesture"] = "none";
		let gesturePhase = 0;
		let jump = clamp((sample.jumpZ ?? 0) / 0.45, 0, 1);
		// Le type de tir module la detente : layup proche du cercle = saut
		// court, trois points = detente pleine.
		if (sample.action === "SHOOT" && sample.shotType) {
			if (
				sample.shotType === "atRim" ||
				sample.shotType === "putBack" ||
				sample.shotType === "tipIn"
			) {
				jump *= 0.72;
			} else if (sample.shotType === "threePointer") {
				jump = Math.min(1, jump * 1.08);
			}
		}
		const swing = wave * (0.25 + 0.45 * duty);
		let handL = { f: -swing, s: -0.42 };
		let handR = { f: swing, s: 0.42 };
		if (sample.action === "SHOOT") {
			gesture = "shoot";
			gesturePhase = clamp(sample.actionProgress ?? 0, 0, 1);
			const up = 0.5 + 0.28 * Math.sin(Math.PI * gesturePhase);
			handL = { f: up, s: -0.24 };
			handR = { f: up, s: 0.24 };
		} else if (sample.action === "FREE_THROW") {
			// Lancer franc : meme geste de tir, plus pose (bras au-dessus de
			// la tete, progression pilotee par le vol du ballon).
			gesture = "freeThrow";
			gesturePhase = clamp(sample.actionProgress ?? 0, 0, 1);
			const up = 0.52 + 0.24 * Math.sin(Math.PI * gesturePhase);
			handL = { f: up, s: -0.22 };
			handR = { f: up, s: 0.22 };
		} else if (sample.action === "PASS") {
			gesture = "pass";
			gesturePhase = clamp(sample.actionProgress ?? 0, 0, 1);
			const extend = 0.42 + 0.38 * gesturePhase;
			handL = { f: extend, s: -0.18 };
			handR = { f: extend, s: 0.18 };
		} else if (sample.action === "RECEIVE") {
			// Reception : les deux mains sortent devant pour attraper le ballon,
			// puis se ramenent legerement pendant le vol (progress 0 -> 1).
			gesture = "receive";
			gesturePhase = clamp(sample.actionProgress ?? 0, 0, 1);
			const catchReach = 0.5 - 0.14 * gesturePhase;
			handL = { f: catchReach, s: -0.26 };
			handR = { f: catchReach, s: 0.26 };
		} else if (sample.action === "REBOUND") {
			gesture = "rebound";
			gesturePhase = clamp(sample.actionProgress ?? 0, 0, 1);
			const reach = 0.32 + 0.22 * Math.sin(Math.PI * gesturePhase);
			handL = { f: reach, s: -0.32 };
			handR = { f: reach, s: 0.32 };
		} else if (sample.handling === true) {
			handR = { f: HAND_BALL_FORWARD, s: HAND_BALL_SIDE };
			handL = { f: -swing * 0.4, s: -0.42 };
		}
		// Posture de role : un poseur d'ecran (halo) ou un defenseur qui conteste
		// (anneau de pression) elargit ses appuis et ses bras ; un joueur en
		// course ou porteur garde la posture neutre.
		const role = roleVisual(sample.state);
		const stance =
			gesture === "none" && sample.handling !== true
				? Math.min(1, role.halo ? 1 : role.outline)
				: 0;
		if (stance > 0 && gesture === "none" && sample.handling !== true) {
			const spread = 0.42 + 0.18 * stance;
			const forward = 0.06 + 0.1 * stance;
			handL = { f: forward, s: -spread };
			handR = { f: forward, s: spread };
		}

		const pose: AvatarPose = {
			speed,
			heading: joint.heading,
			lean,
			duty,
			stride: joint.stride,
			footL: wave * reach,
			footR: -wave * reach,
			bob,
			handling: sample.handling === true,
			gesture,
			gesturePhase,
			jump,
			stance,
			handL,
			handR,
			ball,
		};
		joint.pose = pose;
		this.joints.set(pid, joint);
		return pose;
	}
}
