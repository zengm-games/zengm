/**
 * Horloge de lecture du rendu (spec section 10.2) : une seule source de verite,
 * partagee par le renderer Canvas et le renderer PixiJS.
 *
 * Deux modes :
 *  - **lecture libre** (`targetTick === null`) : le curseur avance au rythme
 *    demande (`speed * ticksPerSecond`), comme dans la demo ;
 *  - **lecture synchronisee** (l'app fournit le tick du dernier play et un
 *    rythme `pace` constant) : le curseur avance au rythme `pace` et ne
 *    ralentit jamais. Le play-by-play est *planifie en temps de jeu* par l'app
 *    (chaque arret est joue quand le curseur atteint son tick), donc entre
 *    deux arrets le curseur cours normalement vers le tick du prochain : etre
 *    en avance sur le dernier play recu est l'etat normal, pas une anomalie.
 *
 * Historique : l'ancienne horloge suivait un play-by-play a cadence murale
 * fixe (un arret toutes les 1,1 s, 0 a 22 s de jeu par arret). Pour absorber
 * cette irregularite elle modulait sa vitesse entre 0,45x et 1,6x du rythme,
 * ce qui faisait alterner sprints et ralentissements des joueurs (mesure :
 * 16-17 % des images au rattrapage max, 26-29 % au ralenti). Le ralentissement
 * "en avance sur le play-by-play" est supprime ici ; il ne reste qu'un
 * rattrapage borne et lisse quand le curseur est reellement *en retard* sur
 * le dernier play (hoquet machine, onglet gele).
 *
 * Le module est pur (aucune dependance au DOM ni au moteur) : il est teste
 * directement dans `tests/clock.test.ts`.
 */

export type ClockStep = {
	/** Nouvelle position (ticks moteur). */
	tick: number;
	/** Le play-by-play a saute : l'appelant resynchronise sa banniere. */
	seek: boolean;
	/** Reserve a la compatibilite : plus jamais vrai en lecture synchronisee. */
	pinned: boolean;
};

export type PlaybackClockOptions = {
	ticksPerSecond: number;
	/** Vitesse de lecture libre (mode demo) ; defaut 1. */
	speed?: number;
	/** Rythme en temps de jeu (ticks moteur par seconde murale) ; null = libre. */
	pace?: number | null;
	/** Saut en avant au-dela duquel on repositionne le curseur (secondes de jeu). */
	seekSeconds?: number;
	/** Retard a partir duquel on rattrape (secondes de jeu). */
	catchUpSeconds?: number;
	/** Facteur de rattrapage maximal (multiple du rythme). */
	maxCatchUpFactor?: number;
	/** Zone morte de la correction de retard (secondes de jeu). */
	deadbandSeconds?: number;
	/** Options historiques conservees pour compatibilite (plus utilisees). */
	leadSeconds?: number;
	maxLeadSeconds?: number;
	pinGraceMs?: number;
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
	/** Tick du dernier play livre ; null = lecture libre. */
	targetTick: number | null = null;
	seekSeconds: number;
	catchUpSeconds: number;
	maxCatchUpFactor: number;
	deadbandSeconds: number;
	/** Options historiques (compatibilite de l'API). */
	leadSeconds: number;
	maxLeadSeconds: number;
	pinGraceMs: number;
	creepFactor: number;
	/** Toujours 0 : l'horloge ne s'epingle plus sur le play-by-play. */
	pinnedMs = 0;
	/**
	 * Debit effectif lisse (ticks/s). Le rattrapage converge vers le debit
	 * souhaite avec une constante de temps ~0.25 s pour eviter les bonds.
	 */
	private smoothRate: number | null = null;
	/** Constante de temps du lissage de vitesse (s murales). */
	private readonly rateTauSeconds = 0.25;

	constructor(options: PlaybackClockOptions) {
		this.ticksPerSecond = Math.max(1, options.ticksPerSecond);
		this.speed = options.speed ?? 1;
		this.pace = normalizePace(options.pace);
		this.seekSeconds = options.seekSeconds ?? 20;
		this.catchUpSeconds = options.catchUpSeconds ?? 2;
		this.maxCatchUpFactor = options.maxCatchUpFactor ?? 1.6;
		this.deadbandSeconds = options.deadbandSeconds ?? 0.25;
		this.leadSeconds = options.leadSeconds ?? 6;
		this.maxLeadSeconds = options.maxLeadSeconds ?? 15;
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

	private get deadbandTicks(): number {
		return Math.max(0, this.deadbandSeconds * this.ticksPerSecond);
	}

	setPace(pace: number | null | undefined): void {
		const next = normalizePace(pace);
		if (next !== this.pace) {
			this.pace = next;
			this.smoothRate = null;
		}
	}

	setSpeed(speed: number): void {
		const next = Math.max(0.25, Math.min(16, speed));
		if (next !== this.speed) {
			this.speed = next;
			this.smoothRate = null;
		}
	}

	/** Positionnement direct (slider, rembobinage, saut). */
	seek(tick: number): void {
		this.cursor = Math.max(0, tick);
		this.pinnedMs = 0;
		this.smoothRate = this.rate;
	}

	/**
	 * Applique le tick du dernier play livre. Retourne `true` si le curseur a
	 * ete repositionne : rembobinage/nouvelle timeline (le tick recule) ou
	 * saut en avant au-dela de `seekSeconds` (reprise, onglet gele) — l'appelant
	 * resynchronise alors sa banniere de commentaire.
	 */
	setTargetTick(tick: number | null): boolean {
		if (tick === null || !Number.isFinite(tick)) {
			this.targetTick = null;
			this.pinnedMs = 0;
			return false;
		}
		const clamped = Math.max(0, tick);
		const previous = this.targetTick;
		this.targetTick = clamped;
		// Les ticks d'un match ne reculent jamais : une baisse signale un
		// rembobinage, une nouvelle timeline ou un autre match.
		const rewound = previous !== null && clamped < previous;
		// Un saut en avant important (reprise, onglet gele, seek) saute l'action
		// manquee au lieu de la traverser en accelere.
		const jumped = clamped - this.cursor > this.seekTicks;
		// Une cible loin derriere le curseur est un rembobinage (seek manuel).
		const behind = clamped < this.cursor - this.seekTicks;
		if (rewound || jumped || behind) {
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

		// En avance sur le dernier play (ou dans la zone morte) : rythme nominal.
		// Entre deux arrets, le curseur court vers le tick du prochain evenement,
		// que l'app planifie en temps de jeu : aucun ralentissement.
		const error = target - this.cursor;
		let desiredRate = base;
		if (error > this.deadbandTicks) {
			// En retard sur le dernier play (hoquet machine, onglet gele) :
			// rattrapage borne, lisse plus bas par la regulation de vitesse.
			desiredRate =
				base *
				Math.min(
					this.maxCatchUpFactor,
					1 + (error - this.deadbandTicks) / this.catchUpTicks,
				);
		}
		const blend = dt > 0 ? 1 - Math.exp(-dt / this.rateTauSeconds) : 0;
		this.smoothRate += (desiredRate - this.smoothRate) * blend;
		const rate = Math.max(
			base,
			Math.min(base * this.maxCatchUpFactor, this.smoothRate),
		);

		this.cursor = Math.max(0, Math.min(maxTick, this.cursor + dt * rate));
		return { tick: this.cursor, seek: false, pinned: false };
	}
}
