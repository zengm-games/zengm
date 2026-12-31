#!/usr/bin/env node
/**
 * Mesure de sensibilite : de combien bougent les stats quand un rating passe a
 * une extreme, tout le reste etant constant et les graines appariees.
 *
 *   node tools/sensitivity.mjs --rating tp --games 24 --out /tmp/sens-tp.json
 *
 * Le roster de base est `syntheticTeams(7, 60)` ; la variante remplace UN index
 * de rating pour les 10 joueurs domicile. Le niveau 60 declare `delta = 0` par
 * construction (c'est la baseline), donc seule la colonne 20/90 est informative.
 * Les deux equipes jouent les memes graines, le delta est apparie.
 */
import { writeFileSync } from "node:fs";
import { MatchSimulation } from "../src/simulation.ts";
import { createPolicy } from "../src/policy/selection.ts";
import { syntheticTeams } from "../src/synthetic.ts";
import { ZENGM_RATINGS_ORDER } from "../src/attributes.ts";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
	const i = args.indexOf(`--${name}`);
	return i === -1 ? fallback : args[i + 1];
};

const ratingName = arg("rating", "");
const index = ZENGM_RATINGS_ORDER.indexOf(ratingName);
if (index === -1) {
	console.error(
		`rating inconnu: ${ratingName} (attendu: ${ZENGM_RATINGS_ORDER.join(", ")})`,
	);
	process.exit(1);
}
const games = Number(arg("games", 24));
const lowLevel = Number(arg("low", 20));
const highLevel = Number(arg("high", 90));
const seedBase = Number(arg("seed-base", 4242));
const out = arg("out", "");

const cloneTeams = () => {
	const { home, away } = syntheticTeams(7, 60);
	return {
		home: {
			...home,
			players: home.players.map((p) => ({ ...p, ratings: [...p.ratings] })),
		},
		away: {
			...away,
			players: away.players.map((p) => ({ ...p, ratings: [...p.ratings] })),
		},
	};
};

const withRating = (level) => {
	const teams = cloneTeams();
	for (const p of teams.home.players) {
		p.ratings[index] = level;
	}
	return teams;
};

const policy = await createPolicy(arg("policy", "heuristic"));

const add = (bag, key, value) => {
	if (!Number.isFinite(value)) {
		return;
	}
	const e = (bag[key] ??= { n: 0, sum: 0, sq: 0 });
	e.n += 1;
	e.sum += value;
	e.sq += value * value;
};

const ratio = (a, b) => (b > 0 ? a / b : 0);

const teamMetrics = (bag, t) => {
	add(bag, "pts", t.pts);
	add(bag, "fga", t.fga);
	add(bag, "tpa", t.tpa);
	add(bag, "fta", t.fta);
	add(bag, "fgPct", ratio(t.fg, t.fga));
	add(bag, "tpPct", ratio(t.tp, t.tpa));
	add(bag, "ftPct", ratio(t.ft, t.fta));
	add(bag, "eFgPct", ratio(t.fg + 0.5 * t.tp, t.fga));
	add(bag, "ast", t.ast);
	add(bag, "stl", t.stl);
	add(bag, "blk", t.blk);
	add(bag, "tov", t.tov);
	add(bag, "tovPct", ratio(t.tov, t.poss));
	add(bag, "orb", t.orb);
	add(bag, "drb", t.drb);
	add(bag, "pf", t.pf);
	add(bag, "poss", t.poss);
};

const playerMetrics = (bag, players, team) => {
	const pts = players.map((p) => p.pts);
	const sd = (values) => {
		const m = values.reduce((a, b) => a + b, 0) / values.length;
		return Math.sqrt(
			values.reduce((a, b) => a + (b - m) ** 2, 0) / values.length,
		);
	};
	add(bag, "pSd", sd(pts));
	add(bag, "pMax", Math.max(...pts));
	add(bag, "pTopShare", ratio(Math.max(...pts), team.pts || 1));
	add(
		bag,
		"pTop3Share",
		ratio(
			[...pts]
				.sort((a, b) => b - a)
				.slice(0, 3)
				.reduce((a, b) => a + b, 0),
			team.pts || 1,
		),
	);
	// Concentration des interceptions : le total d'equipe ne doit pas bouger, la
	// repartition si.
	const steals = players.map((p) => p.stl);
	add(bag, "stlSd", sd(steals));
	add(bag, "stlTopShare", ratio(Math.max(...steals), team.stl || 1));
};

// Decomposition du risque de balle perdue : la probabilite de turnover est une
// constante par point de decision, mais une passe manquée en est une garantie.
// C'est ce qui compose le talent de passeur.
const eventMetrics = (bag, events, team) => {
	let passAtt = 0;
	let passFail = 0;
	let tov = 0;
	for (const e of events) {
		if (e.team !== team) {
			continue;
		}
		if (e.type === "PASS") {
			passAtt++;
			if (e.data?.complete !== true) {
				passFail++;
			}
		} else if (e.type === "TURNOVER") {
			tov++;
		}
	}
	add(bag, "passAtt", passAtt);
	add(bag, "passFail", passFail);
	add(bag, "passFailPct", ratio(passFail, passAtt));
	add(bag, "tovEvent", tov);
};

const run = (level) => {
	const teams = level === null ? cloneTeams() : withRating(level);
	const home = {};
	const away = {};
	let overtimes = 0;
	for (let g = 0; g < games; g++) {
		const sim = new MatchSimulation({
			seed: `sens:${seedBase}:${g}`,
			home: structuredClone(teams.home),
			away: structuredClone(teams.away),
			recordTrajectory: "none",
			policy,
		});
		const result = sim.run();
		overtimes += result.overtimes > 0 ? 1 : 0;
		const [ht, at] = [result.boxScore.teams[0], result.boxScore.teams[1]];
		teamMetrics(home, ht);
		playerMetrics(home, ht.players, ht);
		eventMetrics(home, result.events, 0);
		teamMetrics(away, at);
		playerMetrics(away, at.players, at);
		eventMetrics(away, result.events, 1);
	}
	const digest = (bag) => {
		const o = {};
		for (const [k, e] of Object.entries(bag)) {
			o[k] = {
				mean: e.sum / e.n,
				sd: Math.sqrt(Math.max(0, e.sq / e.n - (e.sum / e.n) ** 2)),
			};
		}
		o.overtimes = overtimes / games;
		return o;
	};
	return { home: digest(home), away: digest(away) };
};

const baseline = run(null);
const low = run(lowLevel);
const high = run(highLevel);

const report = {
	schema: "zengm2d.sensitivity.v1",
	rating: ratingName,
	index,
	games,
	lowLevel,
	highLevel,
	baseline,
	low,
	high,
};

const json = `${JSON.stringify(report, null, 1)}\n`;
if (out) {
	writeFileSync(out, json);
} else {
	process.stdout.write(json);
}
