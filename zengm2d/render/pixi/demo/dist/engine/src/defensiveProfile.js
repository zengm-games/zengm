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
import { Rng } from "./rng.js";
                                                     

                                                     

export const COVERAGE_KINDS                 = ["drop", "switch", "ice"];

                               
	                                                                               
	              
	                                                                 
	                              
	                                                            
	               
	                                                      
	                    
	                                                                                     
	                  
  

/** Pente de l'EWMA : demi-vie d'une dizaine de possessions, un match suffit a peindre. */
const ALPHA = 0.12;
/** Montee en confiance `n/(n+CREDIT_HALF)` : le scouting d'une defense vierge est nul. */
const CREDIT_HALF = 8;
/**
 * Plafond du log-facteur de matchup, exprime en log (0,18 = x1,20 au grand max).
 * 0,3 etait la valeur « intuitive » : elle fait sortir les vols de balle de la
 * bande de realisme et le pts/possession de la tolerance de calibration a 200
 * matchs. La borne vient donc d'une mesure, pas d'un gout.
 */
export const MATCHUP_CLIP = 0.18;
/** Plafond du facteur de couverture (trois options seulement). */
export const COVERAGE_CLIP = 0.12;
/**
 * Ecart de points/possession concades qui donne le facteur de couverture
 * plein. Plus serre que le matchup offensif : une defense n'a que trois
 * leviers, et un quart de point par possession est deja un ecart enorme.
 */
const COVERAGE_FULL_GAP = 0.25;
const COVERAGE_GAIN = COVERAGE_CLIP / COVERAGE_FULL_GAP;
/** Ecart de points/possession qui donne le facteur plein. */
const MATCHUP_FULL_GAP = 0.35;
/** Pente : un ecart de MATCHUP_FULL_GAP vaut exactement MATCHUP_CLIP. */
const MATCHUP_GAIN = MATCHUP_CLIP / MATCHUP_FULL_GAP;

                                            

const bump = (counter         , sample        )          => ({
	value: counter.value + ALPHA * (sample - counter.value),
	n: counter.n + 1,
});

const round3 = (value        )         => Number(value.toFixed(3));

/** Ancres de ligue, par grandeur — mesurer avant d'ecrire ces nombres. */
                              
	                              
	                                       
	                   
	            
	                 
  

/**
 * Profil d'une defense vue par l'attaque d'en face. Sans ancre par grandeur,
 * « le cercle vaut 1,122 pt/possession partout » se lirait comme une
 * vulnerabilite de l'adversaire.
 */
                                        
	                                 
	                                          
	                    
	             
	                  
	                        
  

export class DefensiveProfile {
	        byZone                          ;
	        byCoverage                               ;
	        transition         ;
	        set;        ;
	        extended         ;
	                 anchors                ;

	/** Etat serialisable (snapshot live). */
	toSnapshot()                           {
		return {
			byZone: structuredClone(this.byZone),
			byCoverage: structuredClone(this.byCoverage),
			transition: { ...this.transition },
			set: { ...this.set },
			extended: { ...this.extended },
			anchors: structuredClone(this.anchors),
		};
	}

	static fromSnapshot(snapshot                          )                   {
		const profile = new DefensiveProfile(snapshot.anchors);
		profile.byZone = structuredClone(snapshot.byZone);
		profile.byCoverage = structuredClone(snapshot.byCoverage);
		profile.transition = { ...snapshot.transition };
		profile.set = { ...snapshot.set };
		profile.extended = { ...snapshot.extended };
		return profile;
	}

	constructor(anchors                ) {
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

	record(entry                 )       {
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

	concedes(zone         )         {
		return this.byZone[zone].value;
	}

	concedesCoverage(coverage              )         {
		return this.byCoverage[coverage].value;
	}

	/**
	 * Log-facteur « cette couverture me reussit mieux qu'ailleurs » : ecart a
	 * l'ancre DE CETTE couverture, credite du volume observe, plafonne. Le signe
	 * est l'inverse du matchup offensif (ici on minorise ce qu'on concede), et le
	 * plafond a la meme raison : une defense qui aurait trouve la solution
	 * parfaite cesseroit d'etre lisible — elle serait previsible.
	 */
	coverageBias(coverage              )         {
		const seen = this.byCoverage[coverage];
		const credit = seen.n / (seen.n + CREDIT_HALF);
		const gap = this.anchors.coverage[coverage] - seen.value;
		return (
			Math.max(-COVERAGE_CLIP, Math.min(COVERAGE_CLIP, COVERAGE_GAIN * gap)) *
			credit
		);
	}

	get coverageCount()                               {
		return {
			drop: this.byCoverage.drop.n,
			switch: this.byCoverage.switch.n,
			ice: this.byCoverage.ice.n,
		};
	}

	get observations()                          {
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
	matchupBias(zone         )         {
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
	transitionBias()         {
		const seen = this.transition;
		const credit = seen.n / (seen.n + CREDIT_HALF);
		const gap = seen.value - this.anchors.transition;
		return (
			Math.max(-MATCHUP_CLIP, Math.min(MATCHUP_CLIP, MATCHUP_GAIN * gap)) *
			credit
		);
	}

	/** Taux de possessions prolongees par rebond offensif (lecture, pas un facteur). */
	get extendedRate()         {
		return this.extended.value;
	}

	/** Lecture journalisable (outils, GM, rapports). */
	toReport()                          {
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

/**
 * Decision de couverture sur ecran sur ballon (moteur 1.12.0).
 *
 * Le choix est une loi MULTIPLICATIVE sur des priors, comme le plan offensif, pour
 * une raison mesuree : les priors seuls decrivent le melange que la ligue joue, et
 * un terme additif ferait deriver les volumes sans qu'on sache lequel de la loi ou
 * du bruit a bouge. A identite neutre et sans memoire, on retombe sur les priors.
 *
 * Les priors eux-memes sont un **choix de conception, pas une mesure** : le moteur
 * ne connaissait qu'une couverture (drop, 6 520 possessions observees, switch et ice
 * a zero). La mesure utile est celle qui vient apres — les volumes REELS produits et
 * le points/possession concede par couverture — et non pas un pourcentage invente.
 */
export const COVERAGE_PRIORS                               = {
	drop: 0.6,
	switch: 0.27,
	ice: 0.13,
};

/** Tilt d'identite par franchise, en log : une equipe peut preferer une couverture. */
export const COVERAGE_IDENTITY_GAIN = 0.22;

/**
 * Tilt de style defensif, stable par franchise. Nom de graine distinct de
 * l'identite offensive : une equipe peut jouer drop en defense et trois points en
 * attaque sans que les deux soient lies par construction.
 */
export const coverageIdentityForTeam = (
	tid        ,
	gain = COVERAGE_IDENTITY_GAIN,
)                               => {
	const rng = new Rng(`zengm2d:coverage-identity:${tid}`);
	const tilt                               = { drop: 0, switch: 0, ice: 0 };
	for (const coverage of COVERAGE_KINDS) {
		tilt[coverage] = gain * (rng.next() * 2 - 1);
	}
	return tilt;
};

/**
 * Ecart a l'axe en dessous duquel on ne glace pas (m). Un ecran central n'a pas
 * de ligne de fond vers laquelle renvoyer : `ice` y devient un placement sans
 * signification — mesuree au premier test de geometrie, le defenseur etait pousse
 * a 1,16 m DU MILIEU alors que son homme y etait deja, c'est-a-dire vers l'axe
 * qu'il devait justement nier. La correction est donc dans la DECISION (on ne
 * glace pas un pick central), pas dans un seuil de plus.
 */
export const ICE_MIN_OFF_AXIS_M = 2.2;

/**
 * Couverture autorisee selon la position du porteur : ICE n'existe que sur un
 * ecran lateral (side/edge PnR) ; sinon on retombe sur drop, la couverture
 * historique du moteur.
 */
export const coverageLegalForGeometry = (
	coverage              ,
	offAxis        ,
)               =>
	coverage === "ice" && offAxis < ICE_MIN_OFF_AXIS_M ? "drop" : coverage;

/**
 * Couverture choisie pour la possession. Un seul tirage `rng.next()`, meme sans
 * ecran : la consommation du RNG reste uniforme par possession, ce qui garde la
 * comparaison avant/apres lisible.
 */
export const pickCoverage = (
	rng     ,
	priors                              ,
	logTilt                              ,
)               => {
	let total = 0;
	const weights           = [];
	for (const coverage of COVERAGE_KINDS) {
		const weight =
			Math.max(priors[coverage], 1e-4) * Math.exp(logTilt[coverage]);
		weights.push(weight);
		total += weight;
	}
	let draw = rng.next();
	for (let index = 0; index < COVERAGE_KINDS.length; index++) {
		draw -= weights[index] / total;
		if (draw < 0) {
			return COVERAGE_KINDS[index];
		}
	}
	return COVERAGE_KINDS[COVERAGE_KINDS.length - 1];
};
