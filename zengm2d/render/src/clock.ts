/**
 * Horloge de lecture du rendu (spec section 10.2) : une seule source de verite,
 * partagee par le renderer Canvas et le renderer PixiJS.
 *
 * Deux modes :
 *  - **lecture libre** (`targetTick === null`) : le curseur avance au rythme
 *    demande (`speed * ticksPerSecond`), comme dans la demo ;
 *  - **lecture synchronisee** (l'app fournit le tick du play-by-play et le
 *    rythme mesure `pace`) : le curseur suit le rythme reel du play-by-play.
 *
 * Pourquoi un rythme mesure plutot que `speed * ticksPerSecond` ? Le
 * play-by-play de ZenGM affiche un arret toutes les `speedToMs(speed)`
 * millisecondes, et chaque arret couvre un nombre variable de ticks moteur
 * (~4,5 s de jeu en moyenne au reglage par defaut, soit ~240 ticks/s murale).
 * Un rendu cale sur 4x7 = 28 s de jeu par seconde murale (1680 ticks/s) atteint
 * donc son plafond en une ou deux images puis reste **fige** jusqu'a l'arret
 * suivant : mesure sur le moteur 2D, ~85 % du temps. D'ou :
 *  - un rythme mesure (`pace`) qui suit le play-by-play ;
 *  - un temps d'avance borne (`leadSeconds`) qui absorbe la variance des arrets ;
 *  - une reprise au ralenti (`creepFactor`) si le plafond est atteint : l'image
 *    ne se fige jamais, elle ralentit ;
 *  - un rattrapage borne si le rendu prend du retard, et un `seek` pour les
 *    sauts (avance rapide, rembobinage, changement de match).
 *
 * Le module est pur (aucune dependance au DOM ni au moteur) : il est teste
 * directement dans `tests/clock.test.ts`.
 */

export type ClockStep = {
	/** Nouvelle position (ticks moteur). */
	tick: number;
	/** Le play-by-play a saute : l'appelant resynchronise sa banniere. */
	seek: boolean;
	/** Le plafond est atteint (le rendu ralentit au lieu de se figer). */
	pinned: boolean;
};

export type PlaybackClockOptions = {
	ticksPerSecond: number;
	/** Vitesse de lecture libre (mode demo) ; defaut 1. */
	speed?: number;
	/** Rythme mesure (ticks moteur par seconde murale) ; null = lecture libre. */
	pace?: number | null;
	/** Temps d'avance autorise sur le play-by-play (secondes de jeu). */
	leadSeconds?: number;
	/** Avance maximale quand le plafond est atteint (secondes de jeu). */
	maxLeadSeconds?: number;
	/** Saut au-dela duquel on repositionne le curseur (secondes de jeu). */
	seekSeconds?: number;
	/** Retard a partir duquel on rattrape (secondes de jeu). */
	catchUpSeconds?: number;
	/** Facteur de rattrapage maximal (multiple du rythme). */
	maxCatchUpFactor?: number;
	/** Duree de blocage au plafond avant la reprise au ralenti (ms). */
	pinGraceMs?: number;
	/** Vitesse de reprise au plafond (fraction du rythme). */
	creepFactor?: number;
};

const normalizePace = (pace: number | null | undefined): number | null =>
	typeof pace === "number" && Number.isFinite(pace) && pace > 0 ? pace : null;

export class PlaybackClock {
	/** Position courante, en ticks moteur (peut etre fractionnaire). */
	cursor = 0;
	ticksPerSecond: number;
	speed: number;
	pace: number | null = null;
	/** Tick du play-by-play ; null = lecture libre. */
	targetTick: number | null = null;
	leadSeconds: number;
	maxLeadSeconds: number;
	seekSeconds: number;
	catchUpSeconds: number;
	maxCatchUpFactor: number;
	pinGraceMs: number;
	creepFactor: number;
	/** Duree cumulee passee au plafond (ms). */
	pinnedMs = 0;
	/**
	 * Debit effectif lisse (ticks/s). Le rattrapage ne saute plus d'un facteur
	 * 1 a 6 d'une image a l'autre : la vitesse converge vers le debit souhaite
	 * avec une constante de temps ~0.25 s, ce qui evite les bonds de positions
	 * a chaque arret du play-by-play.
	 */
	private smoothRate: number | null = null;
	/** Constante de temps du lissage de vitesse (s murales). */
	private readonly rateTauSeconds = 0.25;

	constructor(options: PlaybackClockOptions) {
		this.ticksPerSecond = Math.max(1, options.ticksPerSecond);
		this.speed = options.speed ?? 1;
		this.pace = normalizePace(options.pace);
		this.leadSeconds = options.leadSeconds ?? 6;
		this.maxLeadSeconds = options.maxLeadSeconds ?? 15;
		this.seekSeconds = options.seekSeconds ?? 20;
		this.catchUpSeconds = options.catchUpSeconds ?? 2;
		// Plafond de rattrapage volontairement bas (1,6x) : au-dela, le rendu
		// bondissait de 9-13 ticks par image a chaque arret du play-by-play.
		this.maxCatchUpFactor = options.maxCatchUpFactor ?? 1.6;
		// Aucun maintien au plafond par defaut : mesure faite sur le moteur 2D,
		// chaque maintien (meme 250 ms) est percu comme un arret du jeu. Le
		// ralenti (`creepFactor`) prend le relais immediatement.
		this.pinGraceMs = options.pinGraceMs ?? 0;
		this.creepFactor = options.creepFactor ?? 0.45;
	}

	/** Rythme effectif (ticks moteur par seconde murale). */
	get rate(): number {
		return this.pace ?? this.speed * this.ticksPerSecond;
	}

	get leadTicks(): number {
		return this.leadSeconds * this.ticksPerSecond;
	}

	get maxLeadTicks(): number {
		return this.maxLeadSeconds * this.ticksPerSecond;
	}

	private get seekTicks(): number {
		return this.seekSeconds * this.ticksPerSecond;
	}

	private get catchUpTicks(): number {
		return Math.max(1, this.catchUpSeconds * this.ticksPerSecond);
	}

	setPace(pace: number | null | undefined): void {
		this.pace = normalizePace(pace);
	}

	setSpeed(speed: number): void {
		this.speed = Math.max(0.25, Math.min(16, speed));
	}

	/** Positionnement direct (slider, rembobinage, saut). */
	seek(tick: number): void {
		this.cursor = Math.max(0, tick);
		this.pinnedMs = 0;
		this.smoothRate = this.rate;
	}

	/**
	 * Applique la position du play-by-play. Retourne `true` si le curseur a ete
	 * repositionne (rembobinage ou saut) : l'appelant resynchronise alors sa
	 * banniere de commentaire.
	 */
	setTargetTick(tick: number | null): boolean {
		if (tick === null || !Number.isFinite(tick)) {
			this.targetTick = null;
			this.pinnedMs = 0;
			return false;
		}
		const clamped = Math.max(0, tick);
		this.targetTick = clamped;
		if (Math.abs(clamped - this.cursor) > this.seekTicks) {
			this.seek(clamped);
			return true;
		}
		return false;
	}

	/**
	 * Avance d'un pas de temps et retourne la nouvelle position.
	 * `maxTick` borne la position (fin du match, fin de la trajectoire).
	 */
	step(deltaMs: number, maxTick = Number.MAX_SAFE_INTEGER): ClockStep {
		const dt = Math.max(0, deltaMs) / 1000;
		const target = this.targetTick;

		const base = this.rate;
		if (this.smoothRate === null) {
			this.smoothRate = base;
		}

		if (target === null) {
			this.pinnedMs = 0;
			this.smoothRate = base;
			this.cursor = Math.min(maxTick, this.cursor + dt * base);
			return { tick: this.cursor, seek: false, pinned: false };
		}

		const error = target - this.cursor;
		let desiredRate = base;
		if (error > this.catchUpTicks) {
			// En retard (image lente, onglet en arriere-plan…) : rattrapage borne,
			// mais lisse plus bas par la regulation de vitesse.
			desiredRate =
				base * Math.min(this.maxCatchUpFactor, 1 + error / this.catchUpTicks);
		} else if (error > Math.max(2, this.ticksPerSecond * 0.5)) {
			// Petit retard (fin d'un arret du play-by-play) : legere acceleration
			// progressive au lieu d'un bond, avec une zone morte de 0,5 s de jeu
			// pour ne pas osciller sur une derive normale.
			const excess = error - this.ticksPerSecond * 0.5;
			desiredRate = base * (1 + 0.5 * (excess / this.catchUpTicks));
		} else if (error < 0) {
			// En avance sur le play-by-play : on ralentit, mais jamais sous
			// `creepFactor` du rythme. Un ralenti reste du mouvement continu,
			// un arret (l'ancien comportement) est ce qu'on veut eviter.
			desiredRate = Math.max(
				base * this.creepFactor,
				base * (1 + error / this.leadTicks),
			);
		}
		const blend = dt > 0 ? 1 - Math.exp(-dt / this.rateTauSeconds) : 0;
		this.smoothRate += (desiredRate - this.smoothRate) * blend;
		const rate = Math.max(
			base * this.creepFactor,
			Math.min(base * this.maxCatchUpFactor, this.smoothRate),
		);

		const ceiling = Math.min(maxTick, target + this.leadTicks);
		let next = this.cursor + dt * rate;
		let pinned = false;
		if (next >= ceiling) {
			next = ceiling;
			pinned = true;
			this.pinnedMs += Math.max(0, deltaMs);
			if (this.pinnedMs > this.pinGraceMs) {
				// Le play-by-play ne fournit pas encore d'arret : on avance au
				// ralenti (jamais un arret complet, c'est le defaut corrige),
				// borne par `maxLeadSeconds` pour ne pas devancer le direct.
				const creepCeiling = Math.min(maxTick, target + this.maxLeadTicks);
				next = Math.min(
					creepCeiling,
					Math.max(next, this.cursor + dt * base * this.creepFactor),
				);
			}
		} else {
			this.pinnedMs = 0;
		}

		this.cursor = Math.max(0, Math.min(maxTick, next));
		return { tick: this.cursor, seek: false, pinned };
	}
}
