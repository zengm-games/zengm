#!/usr/bin/env node
/**
 * Capteur de profil adverse : ce que chaque defense concede, sur des matchs joues.
 *
 * Deux usages :
 * 1. lire les ANCRES de ligue dont `DefensiveProfile` a besoin (un facteur de
 *    matchup sans ancre mesuree compare une zone au melange global, et favorise
 *    alors le cercle de +2,9 pt sans rien avoir observe — erreur deja commise) ;
 * 2. montrer ce que la defense sait faire aujourd'hui. Tant que `movement.ts` ne
 *    connait quune couverture, `switch` et `ice` doivent sortir a ZERO possession :
 *    C'est la preuve que le profil ne peut pas encore contenir de taux de
 *    changement, et donc qu'une decision defensive est la marche suivante.
 *
 *   node tools/defensive-profile.mjs [--games 100] [--seed-base 5000] [--json]
 */
import { MatchSimulation } from "../src/simulation.ts";
import { syntheticTeams } from "../src/synthetic.ts";
import { NBA_CONFIG } from "../src/sportConfig.ts";

const args = process.argv.slice(2);
const numArg = (name, fallback) => {
	const index = args.indexOf(`--${name}`);
	return index === -1 ? fallback : Number(args[index + 1]);
};

const games = numArg("games", 100);
const seedBase = numArg("seed-base", 5000);

/** Accumulateur independant du profil joue : on veut des MOYENNES de ligue. */
const acc = {
	zone: {},
	coverage: {},
	transition: { points: 0, n: 0 },
	set: { points: 0, n: 0 },
	extended: { hits: 0, n: 0 },
	screened: { n: 0 },
};
const bumpZone = (zone, points) => {
	const slot = (acc.zone[zone] ??= { points: 0, n: 0 });
	slot.points += points;
	slot.n += 1;
};
const bumpCoverage = (coverage, points) => {
	const slot = (acc.coverage[coverage] ??= { points: 0, n: 0 });
	slot.points += points;
	slot.n += 1;
};

for (let index = 0; index < games; index++) {
	const { home, away } = syntheticTeams(7, 60);
	const result = new MatchSimulation({
		seed: `zengm2d:profile:${seedBase}:${index}`,
		home,
		away,
		config: NBA_CONFIG,
		recordTrajectory: "none",
	}).run();
	for (const entry of result.possessionPlan) {
		bumpZone(entry.zone, entry.points);
		if (entry.coverage !== null) {
			bumpCoverage(entry.coverage, entry.points);
			acc.screened.n += 1;
		}
		const bucket = entry.transition ? acc.transition : acc.set;
		bucket.points += entry.points;
		bucket.n += 1;
		acc.extended.n += 1;
		if (entry.extended) {
			acc.extended.hits += 1;
		}
	}
}

const ppp = (slot) => (slot.n === 0 ? 0 : slot.points / slot.n);
const report = {
	schema: "zengm2d.defensive-profile.v1",
	games,
	seedBase,
	moteur: "les possessions soldees portent la zone VEUE par la defense",
	concedeParPlan: Object.fromEntries(
		Object.entries(acc.zone).map(([zone, slot]) => [
			zone,
			{ ppp: Number(ppp(slot).toFixed(4)), possessions: slot.n },
		]),
	),
	concedeParCouverture: Object.fromEntries(
		["drop", "switch", "ice"].map((coverage) => [
			coverage,
			{
				ppp: acc.coverage[coverage]
					? Number(ppp(acc.coverage[coverage]).toFixed(4))
					: null,
				possessions: acc.coverage[coverage]?.n ?? 0,
			},
		]),
	),
	concedeTransition: {
		ppp: Number(ppp(acc.transition).toFixed(4)),
		possessions: acc.transition.n,
	},
	concedePlace: {
		ppp: Number(ppp(acc.set).toFixed(4)),
		possessions: acc.set.n,
	},
	prolongeParRebondOffensif: Number(
		(acc.extended.hits / acc.extended.n).toFixed(4),
	),
	possessionEcrannee: Number((acc.screened.n / acc.extended.n).toFixed(4)),
};

if (args.includes("--json")) {
	process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} else {
	console.log(`Profil adverse — ${games} matchs (graines ${seedBase})`);
	console.log("ce que la defense concede, par plan attaque :");
	for (const [zone, slot] of Object.entries(acc.zone)) {
		console.log(
			`  ${zone.padEnd(14)} ${ppp(slot).toFixed(3)} pt/poss  (${slot.n} possessions)`,
		);
	}
	console.log("couvertures vues :");
	for (const coverage of ["drop", "switch", "ice"]) {
		const slot = acc.coverage[coverage];
		console.log(
			`  ${coverage.padEnd(8)} ${slot ? `${ppp(slot).toFixed(3)} pt/poss (${slot.n} possessions)` : "AUCUNE POSSESSION"}`,
		);
	}
	console.log(
		`  place ${ppp(acc.set).toFixed(3)} | transition ${ppp(acc.transition).toFixed(3)} (${acc.transition.n} poss)`,
	);
	console.log(
		`  prolonge par rebond offensif : ${((100 * acc.extended.hits) / acc.extended.n).toFixed(1)} %`,
	);
	console.log(
		`  possession avec ecran : ${(100 * report.possessionEcrannee).toFixed(1)} %`,
	);
	const untouched =
		(acc.coverage.switch?.n ?? 0) === 0 && (acc.coverage.ice?.n ?? 0) === 0;
	console.log("");
	if (untouched) {
		console.log(
			" Lecture : switch et ice a zero = la defense ne choisit pas encore (baseline 1.11.1).",
		);
	} else {
		console.log(
			" Lecture : les trois couvertures sont jouees. `concedeParCouverture` compare aux",
		);
		console.log(
			" ancres est ce qui rend le profil utile ; un ecart ne prouve rien sans volume, et",
		);
		console.log(
			" la couverture la plus rare reste la moins observee (elle merite plus de matchs).",
		);
	}
}
