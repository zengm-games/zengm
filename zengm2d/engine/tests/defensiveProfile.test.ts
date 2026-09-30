import { test } from "node:test";
import { Rng } from "../src/rng.ts";
import {
	ZONE_KEYS,
	pickZoneWithPlan,
	type ZoneKey,
} from "../src/possessionMemory.ts";
import assert from "node:assert/strict";
import {
	COVERAGE_CLIP,
	DefensiveProfile,
	ICE_MIN_OFF_AXIS_M,
	MATCHUP_CLIP,
	coverageLegalForGeometry,
	pickCoverage,
	type ProfileAnchors,
} from "../src/defensiveProfile.ts";
import { simulateMatch, TUNING } from "../src/simulation.ts";
import { syntheticTeams } from "./fixtures.ts";

/** Ancres reelles mesurees par `tools/defensive-profile.mjs` (60 matchs). */
const ANCHORS: ProfileAnchors = {
	zone: { threePointer: 1.031, atRim: 1.122, lowPost: 1.045, midRange: 0.909 },
	coverage: { drop: 1.052, switch: 1.052, ice: 1.052 },
	transition: 1.018,
	set: 1.05,
	extended: 0.089,
};

test("profil vierge : aucun avantage invente", () => {
	const profile = new DefensiveProfile(ANCHORS);
	assert.equal(
		profile.matchupBias("atRim"),
		0,
		"sans jeu observe, le scouting doit etre nul",
	);
	assert.equal(profile.transitionBias(), 0);
	assert.deepEqual(profile.observations, {
		threePointer: 0,
		atRim: 0,
		lowPost: 0,
		midRange: 0,
	});
});

test("une defense qui tient ses ancres ne recoit aucun tilt", () => {
	// C'est LE test qui aurait attrape l'erreur de la memoire de possession :
	// comparer un plan au melange global favorise mecaniquement les plans deja
	// rentables. Ici chaque plan est juge contre SON propre rendement de ligue.
	const profile = new DefensiveProfile(ANCHORS);
	for (const [zone, anchor] of Object.entries(ANCHORS.zone)) {
		for (let i = 0; i < 40; i++) {
			profile.record({
				zone: zone as keyof typeof ANCHORS.zone,
				coverage: null,
				points: anchor,
				transition: false,
				extended: false,
			});
		}
	}
	for (const zone of Object.keys(
		ANCHORS.zone,
	) as (keyof typeof ANCHORS.zone)[]) {
		assert.ok(
			Math.abs(profile.matchupBias(zone)) < 1e-9,
			`${zone} tilt alors qu'il tient son ancre : ${profile.matchupBias(zone)}`,
		);
	}
});

test("un plan que cette defense subit est signale, dans la limite", () => {
	const profile = new DefensiveProfile(ANCHORS);
	for (let i = 0; i < 40; i++) {
		profile.record({
			zone: "midRange",
			coverage: null,
			points: 2,
			transition: false,
			extended: false,
		});
	}
	const biais = profile.matchupBias("midRange");
	assert.ok(biais > 0, String(biais));
	assert.ok(biais <= MATCHUP_CLIP + 1e-9, `hors plafond: ${biais}`);
	// Et un plan qu'elle tient mieux que l'ancre est delaisse, pas punit au-dela du
	// plafond : le scouting ne doit jamais devenir une specialisation automatisee.
	const solide = new DefensiveProfile(ANCHORS);
	for (let i = 0; i < 40; i++) {
		solide.record({
			zone: "atRim",
			coverage: null,
			points: 0,
			transition: false,
			extended: false,
		});
	}
	assert.ok(solide.matchupBias("atRim") < 0);
	assert.ok(solide.matchupBias("atRim") >= -MATCHUP_CLIP - 1e-9);
});

test("le scouting monte en confiance : deux possessions ne suffisent pas", () => {
	const timide = new DefensiveProfile(ANCHORS);
	for (let i = 0; i < 2; i++) {
		timide.record({
			zone: "threePointer",
			coverage: "drop",
			points: 3,
			transition: false,
			extended: false,
		});
	}
	const confirme = new DefensiveProfile(ANCHORS);
	for (let i = 0; i < 40; i++) {
		confirme.record({
			zone: "threePointer",
			coverage: "drop",
			points: 3,
			transition: false,
			extended: false,
		});
	}
	assert.ok(
		confirme.matchupBias("threePointer") >
			4 * timide.matchupBias("threePointer"),
		`timide ${timide.matchupBias("threePointer")} vs confirme ${confirme.matchupBias("threePointer")}`,
	);
});

test("transition : le retard d'une defense se lit, et reste borne", () => {
	const profile = new DefensiveProfile(ANCHORS);
	for (let i = 0; i < 30; i++) {
		profile.record({
			zone: "atRim",
			coverage: null,
			points: 2,
			transition: true,
			extended: false,
		});
	}
	const biais = profile.transitionBias();
	assert.ok(biais > 0, String(biais));
	assert.ok(biais <= MATCHUP_CLIP + 1e-9, String(biais));
});

test("le journal porte la couverture decidee et la situation de la possession", () => {
	// Trois matchs et les DEUX camps mis en commun : un camp peut legalement ne
	// jamais glacer sur un echantillon de trois matchs (le tilt d'identite et le
	// plan de zone du camp decident si ses porteurs sont loin de l'axe), et ce
	// n'est pas un capteur mort. Les volumes ne se jugent qu'agreges.
	const results = [0, 1, 2].map((index) => {
		const { home, away } = syntheticTeams(7, 60);
		return simulateMatch({
			seed: `zengm2d:test:profil-adverse:${index}`,
			home,
			away,
			recordTrajectory: "none",
		});
	});
	const result = results[0];
	assert.ok(result.possessionPlan.length > 120, "journal trop court");
	for (const entry of result.possessionPlan) {
		assert.ok(
			"coverage" in entry && "transition" in entry && "extended" in entry,
		);
		if (entry.screened) {
			assert.ok(
				["drop", "switch", "ice"].includes(entry.coverage as string),
				`couverture inconnue: ${String(entry.coverage)}`,
			);
		} else {
			assert.equal(entry.coverage, null, "hors ecran, pas de couverture");
		}
	}
	// Integré ici: la DECISION atteint bien le mouvement. Les volumes fins ne se
	// jugent pas sur 175 ecrans — ils sont mesures par `tools/defensive-profile.mjs
	// sur 60 matchs (drop 71,6 %, switch 23,7 %, glace 3,8 % de 3 726 ecrans) et la
	// loi elle-meme est testee au tirage, ci-dessous, ou l'echantillon est maitrise.
	const pooled = { drop: 0, switch: 0, ice: 0 };
	for (const r of results) {
		for (const profile of r.defensiveProfiles as Array<
			Record<string, Record<string, number>>
		>) {
			const count = profile.possessionsParCouverture as unknown as Record<
				string,
				number
			>;
			for (const coverage of ["drop", "switch", "ice"]) {
				pooled[coverage] += count[coverage];
			}
		}
	}
	const total = pooled.drop + pooled.switch + pooled.ice;
	assert.ok(total > 120, `pas assez d'ecrans agreges: ${total}`);
	const part = (coverage: string) => pooled[coverage] / total;
	assert.ok(part("drop") > 0.5 && part("drop") < 0.92, `drop ${part("drop")}`);
	assert.ok(part("switch") > 0.04, `switch absent: ${part("switch")}`);
	// Le flag de transition doit etre cable : zero possession signale un capteur mort.
	const transitions = results.reduce(
		(sum, r) =>
			sum + r.possessionPlan.filter((entry) => entry.transition).length,
		0,
	);
	assert.ok(transitions > 0, "aucune possession marquee comme transition");
});

test("la loi de couverture retombe sur ses priors, et ne cree pas de trou", () => {
	// 20 000 tirages a identite neutre : c'est ICI que la loi se juge, avec un
	// echantillon maitrise (±0,35 pt), pas dans un match de 175 ecrans.
	const rng = new Rng("zengm2d:test:coverage-law");
	const priors = { drop: 0.68, switch: 0.2, ice: 0.12 };
	const neutral = { drop: 0, switch: 0, ice: 0 };
	const counts = { drop: 0, switch: 0, ice: 0 };
	for (let i = 0; i < 20000; i++)
		counts[pickCoverage(rng, priors, neutral)] += 1;
	for (const coverage of ["drop", "switch", "ice"]) {
		const got = counts[coverage] / 20000;
		assert.ok(
			Math.abs(got - priors[coverage]) < 0.01,
			`${coverage} a ${got} contre un prior de ${priors[coverage]}`,
		);
	}
	// Un tilt d'identite ne supprime jamais une couverture: 12 % -> ~15 % au plus.
	const rng2 = new Rng("zengm2d:test:coverage-tilt");
	const tilted = { drop: 0.22, switch: -0.22, ice: 0 };
	const counts2 = { drop: 0, switch: 0, ice: 0 };
	for (let i = 0; i < 20000; i++)
		counts2[pickCoverage(rng2, priors, tilted)] += 1;
	assert.ok(counts2.drop / 20000 > priors.drop, "le tilt favorise n'agit pas");
	assert.ok(
		counts2.ice / 20000 > 0.08 && counts2.ice / 20000 < 0.16,
		`glace deplacee: ${counts2.ice / 20000}`,
	);
});

test("ICE ne se decide que sur un ecran lateral, sinon drop", () => {
	// Un pick central n'a pas de ligne de fond vers laquelle renvoyer : la regle est
	// dans la DECISION (on ne glace pas), pas dans un seuil de placement. Mesure du
	// premier test de geometrie: glace au centre, le defenseur etait pousse vers
	// l'axe qu'il devait nier.
	assert.equal(
		coverageLegalForGeometry("ice", ICE_MIN_OFF_AXIS_M + 0.01),
		"ice",
	);
	assert.equal(coverageLegalForGeometry("ice", 5.2), "ice");
	assert.equal(
		coverageLegalForGeometry("ice", 0),
		"drop",
		"pick central glace",
	);
	assert.equal(
		coverageLegalForGeometry("ice", 1.4),
		"drop",
		"quasi central glace",
	);
	// Les deux autres couvertures n'ont pas cette dependance geometrique.
	assert.equal(coverageLegalForGeometry("drop", 0), "drop");
	assert.equal(coverageLegalForGeometry("switch", 0), "switch");
	assert.equal(coverageLegalForGeometry("switch", 7), "switch");
});

test("memoire defensive : une couverture jugee sur sa propre ancre", () => {
	// Une couverture qui tient SON rendement de ligue ne recoit aucun renfort —
	// sans cette ancre propre, le drop (le plus joue) se renforce lui-meme par
	// construction et la defense se fige. C'est la meme erreur, corrigee deux fois
	// dans ce projet : memoire de possession d'abord, couverture ensuite.
	const profile = new DefensiveProfile(ANCHORS);
	for (let i = 0; i < 40; i++) {
		profile.record({
			zone: "atRim",
			coverage: "drop",
			points: ANCHORS.coverage.drop,
			transition: false,
			extended: false,
		});
	}
	assert.ok(
		Math.abs(profile.coverageBias("drop")) < 1e-9,
		String(profile.coverageBias("drop")),
	);
	// Mieux que l'ancre -> on renforce ; moins bien -> on lache. Signes opposes au
	// matchup offensif, puisqu'ici on minorise ce qu'on CONCEDE.
	const bonne = new DefensiveProfile(ANCHORS);
	const mauvaise = new DefensiveProfile(ANCHORS);
	for (let i = 0; i < 40; i++) {
		bonne.record({
			zone: "atRim",
			coverage: "switch",
			points: ANCHORS.coverage.switch - 0.6,
			transition: false,
			extended: false,
		});
		mauvaise.record({
			zone: "atRim",
			coverage: "switch",
			points: ANCHORS.coverage.switch + 0.6,
			transition: false,
			extended: false,
		});
	}
	assert.ok(
		bonne.coverageBias("switch") > 0,
		String(bonne.coverageBias("switch")),
	);
	assert.ok(
		mauvaise.coverageBias("switch") < 0,
		String(mauvaise.coverageBias("switch")),
	);
	// Et le plafond tient meme sur une experience extreme : la memoire ne doit
	// jamais transformer une defense en automate predictable.
	assert.ok(Math.abs(bonne.coverageBias("switch")) <= COVERAGE_CLIP + 1e-9);
	assert.ok(Math.abs(mauvaise.coverageBias("switch")) <= COVERAGE_CLIP + 1e-9);
});

test("memoire defensive : aucune experience, aucun renfort", () => {
	const profile = new DefensiveProfile(ANCHORS);
	assert.equal(profile.coverageBias("drop"), 0);
	assert.equal(profile.coverageBias("ice"), 0);
});

test("un tilt de memoire deplace les volumes sans supprimer une couverture", () => {
	// Le tirage est la seule facon de juger une loi a 3 options avec un
	// echantillon maitrise (±0,35 pt sur 20 000 tirages).
	const priors = { drop: 0.68, switch: 0.2, ice: 0.12 };
	const rng = new Rng("zengm2d:test:coverage-memory-law");
	const counts = { drop: 0, switch: 0, ice: 0 };
	const tilt = { drop: COVERAGE_CLIP, switch: -COVERAGE_CLIP, ice: 0 };
	for (let i = 0; i < 20000; i++) counts[pickCoverage(rng, priors, tilt)] += 1;
	// Comparaison a la valeur ANALYTIQUE de la loi (prior x exp(tilt) normalise),
	// pas a une borne a l'oeil : 20 000 tirages donnent un echantillonnage de
	// ±0,35 pt, donc un ecart de 1 pt est un defect de loi, pas du bruit.
	const expected: Record<string, number> = {};
	let sum = 0;
	for (const coverage of ["drop", "switch", "ice"]) {
		expected[coverage] = priors[coverage] * Math.exp(tilt[coverage]);
		sum += expected[coverage];
	}
	for (const coverage of ["drop", "switch", "ice"]) {
		const got = counts[coverage] / 20000;
		assert.ok(
			Math.abs(got - expected[coverage] / sum) < 0.01,
			`${coverage}: ${got.toFixed(4)} attendu ${(expected[coverage] / sum).toFixed(4)}`,
		);
		// Preferrer une autre option ne supprime jamais une couverture.
		assert.ok(got > 0.02, `${coverage} a disparu: ${got}`);
	}
});

test("profil lu par l'attaque : la part du plan suit la valeur analytique", () => {
	// 1.13.0 : la defense est lue par le plan. Ce test ne verifie pas « ca bouge » —
	// il verifie que le deplacement est EXACTEMENT celui de la loi :
	// prior x exp(biais du profil), normalise, a ±0,35 pt pres sur 20 000 tirages.
	const friable = new DefensiveProfile(ANCHORS);
	const immobile = new DefensiveProfile(ANCHORS);
	for (let i = 0; i < 60; i++) {
		friable.record({
			zone: "threePointer",
			coverage: null,
			points: ANCHORS.zone.threePointer + 0.6,
			transition: false,
			extended: false,
		});
		immobile.record({
			zone: "threePointer",
			coverage: null,
			points: ANCHORS.zone.threePointer,
			transition: false,
			extended: false,
		});
	}
	// Les priors de ligue sont lus dans TUNING : ce test porte sur la COMPOSITION
	// de la loi, pas sur la valeur des priors, et ne doit pas devenir rouge quand
	// on retune les priors.
	const priors = TUNING.zonePriors;
	const biaisDe = (profile: DefensiveProfile): Record<ZoneKey, number> => {
		const out = {} as Record<ZoneKey, number>;
		for (const zone of ZONE_KEYS) out[zone] = profile.matchupBias(zone);
		return out;
	};
	const biais = biaisDe(friable);
	assert.ok(
		biais.threePointer > 0,
		"une defense friable au trois points ne favorise rien",
	);
	assert.ok(
		Math.abs(biais.midRange) < 1e-9,
		`une zone jamais observee recoit quand meme un avis: ${biais.midRange}`,
	);
	// Valeur attendue de la part du trois points sous cette loi.
	const somme = ZONE_KEYS.reduce(
		(acc, zone) => acc + priors[zone] * Math.exp(biais[zone]),
		0,
	);
	const attendu = (priors.threePointer * Math.exp(biais.threePointer)) / somme;
	const rng = new Rng("zengm2d:test:matchup-plan");
	let trois = 0;
	for (let i = 0; i < 20000; i++) {
		if (pickZoneWithPlan(rng, priors, biais) === "threePointer") trois += 1;
	}
	const observe = trois / 20000;
	assert.ok(
		Math.abs(observe - attendu) < 0.01,
		`part observee ${observe.toFixed(4)} contre la valeur analytique ${attendu.toFixed(4)}`,
	);
	// Et la part doit bien AUGMENTER par rapport au prior seul: lire le profil sert
	// a quelque chose, pas seulement a deplacer le hasard.
	assert.ok(observe > priors.threePointer, `part non favorisee: ${observe}`);
	// Une defense qui tient son ancre ne deplace rien : le profil ne peut pas
	// inventer de preference la ou il n'y a aucun ecart mesure.
	const rngNeutre = new Rng("zengm2d:test:matchup-neutre");
	let troisNeutre = 0;
	for (let i = 0; i < 20000; i++) {
		if (
			pickZoneWithPlan(rngNeutre, priors, biaisDe(immobile)) === "threePointer"
		)
			troisNeutre += 1;
	}
	assert.ok(
		Math.abs(troisNeutre / 20000 - priors.threePointer) < 0.01,
		`la part bouge sans ecart au profil: ${troisNeutre / 20000}`,
	);
});
