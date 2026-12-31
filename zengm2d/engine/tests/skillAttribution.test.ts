import { test } from "node:test";
import assert from "node:assert/strict";
import {
	simulateMatch,
	pickStealer,
	passFailProbability,
	reboundOffensiveRate,
	TUNING,
} from "../src/simulation.ts";
import { Rng } from "../src/rng.ts";
import { syntheticTeams } from "./fixtures.ts";

/**
 * Le talent doit compter — dans les deux sens. Mesure de sensibilite (25-26/09,
 * `tools/sensitivity.mjs`) : forcer `reb` de 20 a 90 sur les dix joueurs ne
 * deplacait ni orb (-1,2 %) ni drb (0,0 %), aucun rating ne deplacait `stl` (le
 * credit allait au plus proche), alors que `pss` seul deplacait les balles
 * perdues de 2,31x. Trois defauts, trois pincements : le partage au rebond suit
 * la force relative (`reboundOffensiveRate`), l'interception suit `stealing`
 * (`pickStealer`), et l'echec d'une passe suit une loi multiplicative
 * (`passFailProbability`).
 */

type Candidate = {
	x: number;
	y: number;
	attrs: { stealing: number };
	tag: string;
};

const thief = (x: number, stealing: number, tag: string): Candidate => ({
	x,
	y: 0,
	attrs: { stealing },
	tag,
});

const countWins = (
	defenders: Candidate[],
	draws: number,
): Record<string, number> => {
	const rng = new Rng("steal-attribution");
	const wins: Record<string, number> = {};
	for (const d of defenders) {
		wins[d.tag] = 0;
	}
	for (let i = 0; i < draws; i++) {
		const winner = pickStealer(defenders, 0, 0, rng);
		if (winner) {
			wins[winner.tag]++;
		}
	}
	return wins;
};

test("rebond : a equipage egal on retrouve l'ancre de ligue calibree", () => {
	assert.equal(reboundOffensiveRate(60, 60), TUNING.offensiveReboundBase);
	assert.equal(reboundOffensiveRate(41.3, 41.3), TUNING.offensiveReboundBase);
});

test("rebond : la force relative deplace le partage, dans les bornes", () => {
	const elite = reboundOffensiveRate(90, 60);
	const faible = reboundOffensiveRate(30, 60);
	assert.ok(
		elite > TUNING.offensiveReboundBase,
		`elite ${elite} devrait depasser l'ancre`,
	);
	assert.ok(
		faible < TUNING.offensiveReboundBase,
		`faible ${faible} devrait rester sous l'ancre`,
	);
	// L'etalement mesure des OR% d'equipe reels (~0,18 a ~0,27) : rien au-dela.
	assert.ok(elite < 0.28, `elite ${elite} hors bande realiste`);
	assert.ok(faible > 0.17, `faible ${faible} hors bande realiste`);
	assert.ok(reboundOffensiveRate(100, 0) <= TUNING.reboundSkillCeil);
	assert.ok(reboundOffensiveRate(0, 100) >= TUNING.reboundSkillFloor);
	// Monotone.
	assert.ok(reboundOffensiveRate(95, 60) > reboundOffensiveRate(85, 60));
	assert.ok(reboundOffensiveRate(60, 95) < reboundOffensiveRate(60, 85));
});

test("interception : a distance egale, le voleur est credite", () => {
	const wins = countWins(
		[thief(1, 95, "elite"), thief(-1, 25, "mollasson")],
		500,
	);
	assert.equal(
		wins.elite,
		500,
		"un voleur a 95 ne devrait jamais perdre contre un a 25 a distance egale",
	);
});

test("interception : la proximite prime sur le talent", () => {
	const wins = countWins(
		[thief(0.15, 5, "proche"), thief(2.3, 95, "loin")],
		500,
	);
	assert.ok(
		wins.proche >= 490,
		`le grand bras a 2,3 m gagne ${wins.proche}/500`,
	);
});

test("interception : personne a portee rend le plus proche, le total d'equipe est preserve", () => {
	const horsPortee = [
		thief(TUNING.stealRadius + 1.6, 70, "lointain"),
		thief(TUNING.stealRadius + 5, 90, "tres lointain"),
	];
	assert.equal(
		pickStealer(horsPortee, 0, 0, new Rng("fallback"))?.tag,
		"lointain",
	);
	assert.equal(pickStealer([], 0, 0, new Rng("vide")), null);
});

/** Roster complet force sur un index de rating (14 = reb). */
const withRebounding = (
	team: ReturnType<typeof syntheticTeams>["home"],
	value: number,
) => {
	for (const p of team.players) {
		p.ratings[14] = value;
	}
	return team;
};

const averageOffensiveRebounds = (homeReb: number, awayReb: number): number => {
	const games = 24;
	let total = 0;
	for (let i = 0; i < games; i++) {
		const { home, away } = syntheticTeams(7, 60);
		const result = simulateMatch({
			seed: `zengm2d:rebound-attribution:${i}`,
			home: withRebounding(home, homeReb),
			away: withRebounding(away, awayReb),
			recordTrajectory: "none",
		});
		total += result.boxScore.teams[0].orb;
	}
	return total / games;
};

test("rebond : un cinq adroit capte plus de rebonds offensifs que le meme cinq maladroit", () => {
	const adroit = averageOffensiveRebounds(95, 25);
	const maladroit = averageOffensiveRebounds(25, 95);
	assert.ok(
		adroit - maladroit > 2,
		`etalement trop faible : ${adroit.toFixed(2)} orb contre ${maladroit.toFixed(2)}`,
	);
});

/**
 * Taux d'interceptions pour 100 minutes dans les memes matchs : le premier
 * joueur est un specialiste, ses quatre coequipiers sont des non-specialistes.
 * On normalise par le temps de jeu parce que la rotation favorise deja les
 * meilleurs defenseurs (9,4 min/match a diq 60 contre 28,1 a diq 95) : sans
 * cela on mesurerait le temps de jeu, pas le bras.
 *
 * 1.22.0 : comparaison appariee (specialiste vs moyenne de ses coequipiers sur
 * les memes 60 matchs) au lieu de deux echantillons croises de 60 matchs. Ces
 * derniers etaient domines par le bruit de comptage (11 contre 24
 * interceptions pour le joueur uniforme selon le tirage) et le ratio mesurait
 * 1,09 apres un simple deplacement de l'entre-deux alors que le mecanisme n'a
 * pas change ; l'ecart 100 contre 0 rend la mesure stable (ratio 2,2).
 */
const STEAL_SAMPLE = 60;
const stealRates = (
	eliteRating: number,
	teammateRating: number,
): { elite: number; teammates: number } => {
	let eliteSteals = 0;
	let eliteMinutes = 0;
	let teammateSteals = 0;
	let teammateMinutes = 0;
	for (let i = 0; i < STEAL_SAMPLE; i++) {
		const { home, away } = syntheticTeams(7, 60);
		for (const [idx, p] of home.players.entries()) {
			p.ratings[11] = idx === 0 ? eliteRating : teammateRating;
		}
		const result = simulateMatch({
			seed: `zengm2d:steal-attribution:${i}`,
			home,
			away,
			recordTrajectory: "none",
		});
		const elitePid = home.players[0].pid;
		for (const p of result.boxScore.teams[0].players) {
			if (p.pid === elitePid) {
				eliteSteals += p.stl ?? 0;
				eliteMinutes += p.min ?? 0;
			} else {
				teammateSteals += p.stl ?? 0;
				teammateMinutes += p.min ?? 0;
			}
		}
	}
	return {
		elite: (eliteSteals / Math.max(eliteMinutes, 1)) * 100,
		teammates: (teammateSteals / Math.max(teammateMinutes, 1)) * 100,
	};
};

test("interception : le specialist vole plus par minute que son equipier moyen", () => {
	const rates = stealRates(100, 0);
	assert.ok(
		rates.elite > rates.teammates * 1.5,
		`taux elite ${rates.elite.toFixed(2)} vs coequipiers ${rates.teammates.toFixed(2)} pour 100 min sur ${STEAL_SAMPLE} matchs : le talent ne filtre pas`,
	);
});

test("passe : la loi multiplicative garde un niveau de ligue et un etalement bornes", () => {
	// Niveau : ~1,65 % par passe a passing 50 sans pression (reference NBA ~2 %).
	assert.ok(
		Math.abs(passFailProbability(50, 0, 8) - TUNING.passFailBase) < 1e-9,
	);
	// Le terme de talent seul est raide (8x entre 20 et 90 sans pression) : ce qui
	// compte, c'est le ratio en jeu, ou la pression s'ajoute des deux cotes. Il est
	// mesure par le test de balles perdues ci-dessous.
	// Pression pleine + passe longue (> 18 m) : passPressureCost (0,02, recale
	// par le fix defensif 1.10.0 — le defenseur presse est desormais reellement
	// proche, l'unite de pression coute moins) + bonus distance 0,05.
	assert.ok(
		Math.abs(
			passFailProbability(50, 1, 20) -
				TUNING.passFailBase -
				TUNING.passPressureCost -
				0.05,
		) < 1e-9,
	);
	const inPlay =
		passFailProbability(20, 0.15, 8) / passFailProbability(90, 0.15, 8);
	assert.ok(
		inPlay > 2 && inPlay < 3.2,
		`ratio d'echec en jeu 20/90 = ${inPlay.toFixed(2)}`,
	);
	// Monotone sur toute l'echelle, stricte la ou un match joue vraiment.
	for (let p = 10; p < 90; p += 10) {
		assert.ok(
			passFailProbability(p, 0.2, 8) > passFailProbability(p + 10, 0.2, 8),
			`plante a ${p}`,
		);
	}
	assert.ok(passFailProbability(100, 0, 8) < passFailProbability(50, 0, 8));
	// Bornes : meme un cinq a 0 sous pression ne fait pas perdre la balle une fois
	// sur deux, et un cinq a 100 ne devient pas immunise.
	assert.ok(passFailProbability(0, 1, 25) <= 0.25);
	assert.ok(passFailProbability(100, 0, 8) >= 0.002);
});

/**
 * Balles perdues dans les MEMES matchs : l'equipe a domicile a `pss` 20, la
 * visiteuse 90. Comparaison appariee (1.23.0) : deux echantillons croises de
 * 24 matchs etaient domines par le bruit de comptage (~10 balles perdues par
 * equipe et par match) et le ratio pouvait tomber a 1,0 apres un simple
 * changement de trajectoire. Le ratio mesure ici est ~1,34.
 */
const turnoversWithPassing = (
	lowPassing: number,
	highPassing: number,
): {
	maladroit: number;
	adroit: number;
} => {
	const games = 24;
	let low = 0;
	let high = 0;
	for (let i = 0; i < games; i++) {
		const { home, away } = syntheticTeams(7, 60);
		for (const p of home.players) {
			p.ratings[13] = lowPassing;
		}
		for (const p of away.players) {
			p.ratings[13] = highPassing;
		}
		const result = simulateMatch({
			seed: `zengm2d:pass-sensitivity:${i}`,
			home,
			away,
			recordTrajectory: "none",
		});
		low += result.boxScore.teams[0].tov;
		high += result.boxScore.teams[1].tov;
	}
	return { maladroit: low / games, adroit: high / games };
};

test("passe : un etalement de talent ne fait plus exploser les balles perdues", () => {
	const { maladroit, adroit } = turnoversWithPassing(20, 90);
	const ratio = maladroit / adroit;
	// Mesure 25/09 : 2,31x avant la loi multiplicative (12,1x d'echec par passe
	// compose sur ~210 passes). L'etalement reel des TO% d'equipe NBA est de ~1,4.
	assert.ok(
		ratio > 1.1 && ratio < 1.7,
		`ratio TO 20/90 = ${ratio.toFixed(2)} (${maladroit.toFixed(1)} vs ${adroit.toFixed(1)}) : sur-couplage ou talent absent`,
	);
});
