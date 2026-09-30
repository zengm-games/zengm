import { test } from "node:test";
import assert from "node:assert/strict";
import {
	DefensiveProfile,
	MATCHUP_CLIP,
	type ProfileAnchors,
} from "../src/defensiveProfile.ts";
import { simulateMatch } from "../src/simulation.ts";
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

test("le journal porte la couverture et la situation, sans changer le match", () => {
	const { home, away } = syntheticTeams(7, 60);
	const result = simulateMatch({
		seed: "zengm2d:test:profil-adverse",
		home,
		away,
		recordTrajectory: "none",
	});
	assert.ok(result.possessionPlan.length > 120, "journal trop court");
	for (const entry of result.possessionPlan) {
		assert.ok(
			"coverage" in entry && "transition" in entry && "extended" in entry,
		);
		if (entry.screened) {
			assert.equal(
				entry.coverage,
				"drop",
				"seule couverture existante aujourd'hui",
			);
		} else {
			assert.equal(entry.coverage, null, "hors ecran, pas de couverture");
		}
	}
	// La preuve attendue par la feuille de route : tant que la defense ne choisit
	// pas, un profil qui pretendrait mesurer un taux de changement mesure du vide.
	const profiles = result.defensiveProfiles as Array<
		Record<string, Record<string, number>>
	>;
	const counts = profiles.map(
		(p) => p.possessionsParCouverture as unknown as Record<string, number>,
	);
	for (const count of counts) {
		assert.ok(count.drop > 0, "aucune couverture enregistree");
		assert.equal(
			count.switch,
			0,
			"switch compte alors qu'il n'existe pas encore",
		);
		assert.equal(count.ice, 0, "ice compte alors qu'il n'existe pas encore");
	}
	// Le flag de transition doit etre cable : zero possession signale un capteur mort.
	const transitions = result.possessionPlan.filter(
		(entry) => entry.transition,
	).length;
	assert.ok(transitions > 0, "aucune possession marquee comme transition");
});
