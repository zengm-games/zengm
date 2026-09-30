/**
 * Rythme du match 2D en direct (basket) : le play-by-play est l'horloge de
 * reference de la vue live — il affiche un arret toutes les `speedToMs(speed)`
 * millisecondes — mais chaque arret couvre un nombre variable de ticks moteur
 * (~4,5 s de jeu en moyenne au reglage par defaut, soit ~240 ticks par seconde
 * murale, mesure sur le moteur).
 *
 * Le rendu 2D ne peut donc pas avancer a une vitesse fixe : cale sur
 * `speed * ticksPerSecond` (1680 ticks/s au reglage par defaut), il atteint son
 * plafond en une ou deux images puis reste fige jusqu'a l'arret suivant (~85 %
 * du temps mesure). `PaceEstimator` mesure le rythme reel sur une fenetre
 * glissante d'arrets et ignore les echantillons non significatifs (pause,
 * rembobinage, avance rapide).
 *
 * Module pur (ni DOM ni moteur) : teste directement.
 */
export type PaceEntry = { tick?: number };

export type PaceSample = { tick: number; wallMs: number };

/** Fenetre glissante (ms) : assez longue pour lisser, assez courte pour suivre. */
export const PACE_WINDOW_MS = 8000;
/** Duree minimale couverte par la fenetre pour publier un rythme. */
export const PACE_MIN_SPAN_MS = 1500;
/** Trou au-dela duquel on repart de zero (pause longue, onglet inactif). */
export const PACE_MAX_GAP_MS = 20000;

/** Bornes de securite : ~1 s et ~60 s de jeu par seconde murale. */
const PACE_MIN = 60;
const PACE_MAX = 3600;

const normalize = (pace: number | null): number | null =>
	pace !== null && Number.isFinite(pace) && pace >= PACE_MIN && pace <= PACE_MAX
		? pace
		: null;

export class PaceEstimator {
	/** Rythme courant (ticks moteur par seconde murale) ; null = inconnu. */
	pace: number | null = null;
	/** Nombre d'echantillons utilises pour le dernier calcul (diagnostic). */
	samplesUsed = 0;
	/** Nombre d'arrets vus depuis le debut (diagnostic). */
	stopsSeen = 0;
	private samples: PaceSample[] = [];
	private windowMs: number;

	/**
	 * `windowMs` : longueur de la fenetre de mesure. Courte = suit les variations
	 * locales du play-by-play (moins de ralentissements), longue = plus lisse.
	 */
	constructor(options: { windowMs?: number } = {}) {
		this.windowMs = Math.max(
			PACE_MIN_SPAN_MS,
			options.windowMs ?? PACE_WINDOW_MS,
		);
	}

	/**
	 * Ajoute une observation (tick du play-by-play, horodatage mural) et retourne
	 * le rythme estime. Un tick qui recule ou un trou de plus de `PACE_MAX_GAP_MS`
	 * remet la fenetre a zero (nouveau match, rembobinage, avance rapide).
	 */
	push(tick: number, wallMs: number): number | null {
		const last = this.samples.at(-1);
		if (last && tick === last.tick) {
			// Deux plays du meme evenement moteur : le tick n'apprend rien de
			// plus (ne pas casser la fenetre, sinon la mesure ne converge pas).
			return this.pace;
		}
		if (
			last &&
			(tick < last.tick ||
				!Number.isFinite(wallMs) ||
				wallMs - last.wallMs > PACE_MAX_GAP_MS)
		) {
			this.samples = [];
		}
		this.samples.push({ tick, wallMs });
		this.stopsSeen += 1;

		while (
			this.samples.length >= 2 &&
			wallMs - this.samples[0]!.wallMs > this.windowMs
		) {
			this.samples.shift();
		}
		this.samplesUsed = this.samples.length;

		const first = this.samples[0];
		const newest = this.samples.at(-1);
		if (!first || !newest) {
			return this.pace;
		}
		const spanMs = newest.wallMs - first.wallMs;
		const spanTicks = newest.tick - first.tick;
		if (spanMs >= PACE_MIN_SPAN_MS && spanTicks > 0) {
			const measured = normalize((spanTicks / spanMs) * 1000);
			// Un echantillon aberrant (gros sursaut du play-by-play) ne doit pas
			// effacer la mesure : on garde le dernier rythme valide.
			if (measured !== null) {
				this.pace = measured;
			}
		}
		return this.pace;
	}

	/** Vide la fenetre mais garde le dernier rythme connu (changement de vitesse). */
	reset(): void {
		this.samples = [];
		this.samplesUsed = 0;
	}

	/** Efface tout, y compris le rythme (nouveau match). */
	clear(): void {
		this.reset();
		this.pace = null;
		this.stopsSeen = 0;
	}
}

/**
 * Rythme theorique du match, deduit du calendrier complet du play-by-play :
 * `totalTicksCouverts / (nombre d'arrets x duree d'un arret)`. Sert de valeur
 * initiale au rendu : sans elle, la premiere seconde de match se fige (le temps
 * que la mesure glissante soit disponible).
 */
export const initialPaceFromSchedule = (
	entries: readonly PaceEntry[],
	wallMsPerStop: number,
): number | null => {
	if (!Number.isFinite(wallMsPerStop) || wallMsPerStop <= 0) {
		return null;
	}
	const ticks = entries
		.map((entry) => entry?.tick)
		.filter((tick): tick is number => typeof tick === "number" && tick >= 0);
	if (ticks.length < 20) {
		return null;
	}
	const first = ticks[0]!;
	const last = ticks.at(-1)!;
	const spanTicks = last - first;
	if (spanTicks <= 0) {
		return null;
	}
	// Les ticks couverts au-dela du dernier arret (fin de match) ne sont pas
	// comptes : le rapport reste une estimation du rythme moyen des arrets.
	return normalize((spanTicks / ((ticks.length - 1) * wallMsPerStop)) * 1000);
};

/** Libelle court pour les logs et le diagnostic. */
export const paceLabel = (
	pace: number | null,
	ticksPerSecond: number,
): string =>
	pace === null
		? "rythme inconnu"
		: `${(pace / ticksPerSecond).toFixed(1)} s de jeu / s murale`;
