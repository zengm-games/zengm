/**
 * Memoire de possession : pourquoi une equipe choisit tel ou tel plan.
 *
 * Le moteur savait OU aller (mouvement, espacement, ecrans) mais pas POURQUOI :
 * `pickZone` etait un tirage sur des priors de ligue, identique pour les 30
 * equipes et sans memoire du resultat precedent. Ce module porte la couche
 * manquante — une intention persistante et bornee — sans toucher au mouvement.
 *
 * Deux disciplines heritees du reste du projet :
 *
 * 1. Loi MULTIPLICATIVE sur les priors, jamais additive. Un terme ajoute a chaque
 *    possession, meme petit, est un multiplicateur cache qui se propage sur ~200
 *    possessions par match (cf. la loi d'echec de passe, moteur 1.5.0). Ici toute
 *    preference est un log-facteur centre sur 0 : a niveau moyen et sans
 *    historique, on retombe exactement sur les priors de ligue.
 * 2. TOUT est borne. Une IA qui rejoue ce qui a marche une fois est une IA
 *    exploitable : le poids du succes recent est plafonne, et sature avec la
 *    quantite de jeu observe (un facteur ne vaut rien apres deux possessions).
 */
import { Rng } from "./rng.ts";

export type ZoneKey = "threePointer" | "atRim" | "lowPost" | "midRange";

export const ZONE_KEYS: ZoneKey[] = [
	"threePointer",
	"atRim",
	"lowPost",
	"midRange",
];

export type PossessionRecord = {
	zone: ZoneKey;
	/** L'possession a-t-elle passe par un ecran sur ballon (PnR) ? Consigne des
	 * maintenant pour que l'axe soit disponible ; seul le choix de zone est
	 * conditionne pour l'instant (une seule modification de comportement a la fois,
	 * sinon la recalibration ne dit plus rien). */
	screened: boolean;
	/** Panier marques par cette equipe sur cette possession (0..n). */
	points: number;
};

/** Part de succes recent dans le poids total du plan (EWMA). */
const SUCCESS_ALPHA = 0.22;
/** Montee en confiance : un facteur n'a de valeur qu'apres quelques possessions. */
const SUCCESS_CREDIT_HALF = 5;
/** Plafond du log-facteur « ca a marche » : au-dela, l'equipe devient previsible. */
const SUCCESS_CLIP = 0.45;
/** Pente du log-facteur de succes, en unites de points/possession d'ecart. */
const SUCCESS_GAIN = 0.4;

/**
 * Memoire d'une equipe : moyenne glissante des points par possession, par zone,
 * comparee a ce que CETTE zone rapporte en ligue — pas a la moyenne de l'equipe.
 *
 * La nuance n'est pas esthetique : comparer une zone au melange global favorise
 * structurellement les plans a fort rendement. Mesure sur 40 matchs, un panier
 * interieur vaut 1,122 point/possession et un mi-distance 0,909 — une memoire
 * « relative a la moyenne de mon jeu » donc envoyait mecaniquement plus de monde
 * au cercle (+2,9 pt de part) et desertait le poste bas (−2,7 pt), sans que rien
 * n'ait ete observe. L'ancre par plan rend la memoire incapable de deplacer la
 * moyenne de ligue : elle ne peut que signaler un ecart LOCAL.
 */
export type PossessionMemorySnapshot = {
	byZone: Record<ZoneKey, number>;
	baseline: Record<ZoneKey, number>;
	plays: Record<ZoneKey, number>;
	total: number;
};

export class PossessionMemory {
	private byZone: Record<ZoneKey, number>;
	private baseline: Record<ZoneKey, number>;
	private plays: Record<ZoneKey, number>;
	private total = 0;

	constructor(baselinePointsPerPossession: Record<ZoneKey, number>) {
		this.baseline = { ...baselinePointsPerPossession };
		this.byZone = { ...baselinePointsPerPossession };
		this.plays = { threePointer: 0, atRim: 0, lowPost: 0, midRange: 0 };
	}

	/** Etat serialisable (snapshot live). */
	toSnapshot(): PossessionMemorySnapshot {
		return {
			byZone: { ...this.byZone },
			baseline: { ...this.baseline },
			plays: { ...this.plays },
			total: this.total,
		};
	}

	static fromSnapshot(snapshot: PossessionMemorySnapshot): PossessionMemory {
		const memory = new PossessionMemory(snapshot.baseline);
		memory.byZone = { ...snapshot.byZone };
		memory.baseline = { ...snapshot.baseline };
		memory.plays = { ...snapshot.plays };
		memory.total = snapshot.total;
		return memory;
	}

	record(entry: PossessionRecord): void {
		this.byZone[entry.zone] +=
			SUCCESS_ALPHA * (entry.points - this.byZone[entry.zone]);
		this.plays[entry.zone] += 1;
		this.total += 1;
	}

	get size(): number {
		return this.total;
	}

	/**
	 * Log-facteur « ce plan rapporte plus ici qu'ailleurs » ; nul avant d'avoir
	 * observe, plafonne ensuite.
	 */
	zoneBias(zone: ZoneKey): number {
		const plays = this.plays[zone];
		// n/(n+k) : deux possessions ne fondent pas un plan de match.
		const credit = plays / (plays + SUCCESS_CREDIT_HALF);
		const gap = this.byZone[zone] - this.baseline[zone];
		return (
			Math.max(-SUCCESS_CLIP, Math.min(SUCCESS_CLIP, SUCCESS_GAIN * gap)) *
			credit
		);
	}
}

/**
 * Selection de zone : priors de ligue × facteurs exponentiels, puis tirage.
 *
 * Un seul appel a `rng.next()` par possession, comme l'ancien tirage : la
 * consommation du RNG ne change pas de forme, ce qui limite la divergence d'un
 * match a l'autre et garde la comparaison avant/apres lisible.
 */
export const pickZoneWithPlan = (
	rng: Rng,
	priors: Record<ZoneKey, number>,
	logFactors: Record<ZoneKey, number>,
): ZoneKey => {
	let total = 0;
	const weights: number[] = [];
	for (const zone of ZONE_KEYS) {
		// prior * 0 au moins : une zone jamais choisie ne peut pas redevenir
		// accessible par une preference, elle resterait un trou de calibration.
		const w = Math.max(priors[zone], 1e-4) * Math.exp(logFactors[zone]);
		weights.push(w);
		total += w;
	}
	let draw = rng.next();
	for (let index = 0; index < ZONE_KEYS.length; index++) {
		draw -= weights[index] / total;
		if (draw < 0) {
			return ZONE_KEYS[index];
		}
	}
	return ZONE_KEYS[ZONE_KEYS.length - 1];
};

/** Facteurs neutres (log = 0 partout) : retombe sur les priors de ligue. */
export const neutralLogFactors = (): Record<ZoneKey, number> => ({
	threePointer: 0,
	atRim: 0,
	lowPost: 0,
	midRange: 0,
});

/**
 * Style de jeu d'une equipe : un tilt de zone stable sur tout le match, tire d'une
 * graine derivee du `tid`. Deux matchs de la meme equipe se ressemblent, deux
 * equipes differentes non. Borne a ±gain en log : assez pour rendre une identite
 * lisible et mesurable, pas assez pour deplacer les moyennes de ligue.
 */
export const identityForTeam = (
	tid: number,
	gain: number,
): Record<ZoneKey, number> => {
	const rng = new Rng(`zengm2d:identity:${tid}`);
	const factors = neutralLogFactors();
	for (const zone of ZONE_KEYS) {
		factors[zone] = gain * (rng.next() * 2 - 1);
	}
	return factors;
};
