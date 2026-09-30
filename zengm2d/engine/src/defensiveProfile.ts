/**
 * Profil adverse : ce que CETTE defense concede, appris des possessions jouees.
 *
 * La memoire de possession repond « mon equipe reussit bien ce plan ici ». Le
 * profil repond une autre question — « cette defense particuliere est vulnerable
 * a ce plan » — et c'est la difference entre memoire et adaptation.
 *
 * Meme discipline que `possessionMemory.ts`, parce qu'elle a deja coutee une
 * recalibration :
 * 1. toute comparaison se fait a une **ancre propre a la grandeur mesuree**, jamais
 *    au melange global (comparer une zone a la moyenne d'equipe favorisait le
 *    cercle de +2,9 pt sans rien avoir observe) ;
 * 2. toute preference est un **log-facteur centre, borne, et credite** par la
 *    quantite de jeu reellement vue : deux possessions ne fondent pas un scouting.
 *
 * Ce module n'observe que : il ne modifie aucun comportement. Ses ancres sont
 * mesurees par `tools/defensive-profile.mjs`. Brancher sa sortie dans la selection
 * de plan est une modification de comportement a part entiere, donc une
 * recalibration a part entiere.
 */
import type { ZoneKey } from "./possessionMemory.ts";

export type CoverageKind = "drop" | "switch" | "ice";

export const COVERAGE_KINDS: CoverageKind[] = ["drop", "switch", "ice"];

export type FacedPossession = {
	/** Plan de l'attaque sur cette possession, celui que la defense a du tenir. */
	zone: ZoneKey;
	/** Couverture decidee sur l'ecran sur ballon ; null hors PnR. */
	coverage: CoverageKind | null;
	/** Points encaisses par la defense sur cette possession. */
	points: number;
	/** Contre-attaque : la defense n'etait pas placee. */
	transition: boolean;
	/** L'attaque a garde le ballon (rebond offensif) : la possession a ete prolongee. */
	extended: boolean;
};

/** Pente de l'EWMA : demi-vie d'une dizaine de possessions, un match suffit a peindre. */
const ALPHA = 0.12;
/** Montee en confiance `n/(n+CREDIT_HALF)` : le scouting d'une defense vierge est nul. */
const CREDIT_HALF = 8;
/** Plafond du log-facteur de matchup, exprime en log (0,3 = x1,35 au grand max). */
export const MATCHUP_CLIP = 0.3;
/** Ecart de points/possession qui donne le facteur plein. */
const MATCHUP_FULL_GAP = 0.35;
/** Pente : un ecart de MATCHUP_FULL_GAP vaut exactement MATCHUP_CLIP. */
const MATCHUP_GAIN = MATCHUP_CLIP / MATCHUP_FULL_GAP;

type Counter = { value: number; n: number };

const bump = (counter: Counter, sample: number): Counter => ({
	value: counter.value + ALPHA * (sample - counter.value),
	n: counter.n + 1,
});

const round3 = (value: number): number => Number(value.toFixed(3));

/** Ancres de ligue, par grandeur — mesurer avant d'ecrire ces nombres. */
export type ProfileAnchors = {
	zone: Record<ZoneKey, number>;
	coverage: Record<CoverageKind, number>;
	transition: number;
	set: number;
	extended: number;
};

/**
 * Profil d'une defense vue par l'attaque d'en face. Sans ancre par grandeur,
 * « le cercle vaut 1,122 pt/possession partout » se lirait comme une
 * vulnerabilite de l'adversaire.
 */
export class DefensiveProfile {
	private byZone: Record<ZoneKey, Counter>;
	private byCoverage: Record<CoverageKind, Counter>;
	private transition: Counter;
	private set: Counter;
	private extended: Counter;
	private readonly anchors: ProfileAnchors;

	constructor(anchors: ProfileAnchors) {
		this.anchors = anchors;
		this.byZone = {
			threePointer: { value: anchors.zone.threePointer, n: 0 },
			atRim: { value: anchors.zone.atRim, n: 0 },
			lowPost: { value: anchors.zone.lowPost, n: 0 },
			midRange: { value: anchors.zone.midRange, n: 0 },
		};
		this.byCoverage = {
			drop: { value: anchors.coverage.drop, n: 0 },
			switch: { value: anchors.coverage.switch, n: 0 },
			ice: { value: anchors.coverage.ice, n: 0 },
		};
		this.transition = { value: anchors.transition, n: 0 };
		this.set = { value: anchors.set, n: 0 };
		this.extended = { value: anchors.extended, n: 0 };
	}

	record(entry: FacedPossession): void {
		this.byZone[entry.zone] = bump(this.byZone[entry.zone], entry.points);
		if (entry.coverage !== null) {
			this.byCoverage[entry.coverage] = bump(
				this.byCoverage[entry.coverage],
				entry.points,
			);
		}
		if (entry.transition) {
			this.transition = bump(this.transition, entry.points);
		} else {
			this.set = bump(this.set, entry.points);
		}
		this.extended = bump(this.extended, entry.extended ? 1 : 0);
	}

	concedes(zone: ZoneKey): number {
		return this.byZone[zone].value;
	}

	concedesCoverage(coverage: CoverageKind): number {
		return this.byCoverage[coverage].value;
	}

	get coverageCount(): Record<CoverageKind, number> {
		return {
			drop: this.byCoverage.drop.n,
			switch: this.byCoverage.switch.n,
			ice: this.byCoverage.ice.n,
		};
	}

	get observations(): Record<ZoneKey, number> {
		return {
			threePointer: this.byZone.threePointer.n,
			atRim: this.byZone.atRim.n,
			lowPost: this.byZone.lowPost.n,
			midRange: this.byZone.midRange.n,
		};
	}

	/**
	 * Log-facteur « ce plan rapporte plus contre CE adversaire ». Il ne peut pas
	 * inventer d'avantage : il lit un ecart a l'ancre de la meme grandeur, et
	 * reste nul tant que le scouting n'a pas de jeu derriere lui.
	 */
	matchupBias(zone: ZoneKey): number {
		const seen = this.byZone[zone];
		const credit = seen.n / (seen.n + CREDIT_HALF);
		const gap = seen.value - this.anchors.zone[zone];
		return (
			Math.max(-MATCHUP_CLIP, Math.min(MATCHUP_CLIP, MATCHUP_GAIN * gap)) *
			credit
		);
	}

	/**
	 * Log-facteur « cette defense est en retard en transition » : il beneficie a
	 * tous les plans rapides, pas a un seul, donc il se lit separement du matchup.
	 */
	transitionBias(): number {
		const seen = this.transition;
		const credit = seen.n / (seen.n + CREDIT_HALF);
		const gap = seen.value - this.anchors.transition;
		return (
			Math.max(-MATCHUP_CLIP, Math.min(MATCHUP_CLIP, MATCHUP_GAIN * gap)) *
			credit
		);
	}

	/** Taux de possessions prolongees par rebond offensif (lecture, pas un facteur). */
	get extendedRate(): number {
		return this.extended.value;
	}

	/** Lecture journalisable (outils, GM, rapports). */
	toReport(): Record<string, unknown> {
		return {
			concedeParPlan: {
				threePointer: round3(this.byZone.threePointer.value),
				atRim: round3(this.byZone.atRim.value),
				lowPost: round3(this.byZone.lowPost.value),
				midRange: round3(this.byZone.midRange.value),
			},
			concedeParCouverture: {
				drop: round3(this.byCoverage.drop.value),
				switch: round3(this.byCoverage.switch.value),
				ice: round3(this.byCoverage.ice.value),
			},
			possessionsParCouverture: this.coverageCount,
			concedeTransition: round3(this.transition.value),
			concedePlace: round3(this.set.value),
			prolongeParRebondOffensif: round3(this.extended.value),
			observations: this.observations,
		};
	}
}
