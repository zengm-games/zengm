/**
 * Garde de l'echantillon du test `interception : le specialist vole plus...`.
 *
 * Ce test compare deux cinqs appies par graine (un voleur a 95 contre un cinq a
 * 60) et borne leur ratio. Un bootstrap appie montre que la borne n'a de sens
 * qu'au-dela de ~60 matchs :
 *
 *   node tools/steal-attribution.mjs 20   -> ratio 1,40, IC95 [0,80 ; 3,51]
 *   node tools/steal-attribution.mjs 60   -> ratio 2,29, IC95 [1,51 ; 4,18]
 *
 * A 20 matchs, n'importe quelle loi de jeu deplace le ratio de moitie par pur
 * bruit de graines : le test devient une loterie qui accusera a tort le
 * changement en cours. Utiliser cet outil avant de toucher la borne du test.
 * Reference v1.12.1 (biais de matchup a zero), a 60 matchs : 1,81 [1,18 ; 3,39].
 */
import { simulateMatch } from "../src/simulation.ts";
import { syntheticTeams } from "../tests/fixtures.ts";

const GAMES = Number(process.argv[2] ?? 60);

const run = (eliteRating, others) => {
	const rows = [];
	for (let i = 0; i < GAMES; i++) {
		const { home, away } = syntheticTeams(7, 60);
		for (const [idx, p] of home.players.entries()) {
			p.ratings[11] = idx === 0 ? eliteRating : others;
		}
		const result = simulateMatch({
			seed: `zengm2d:steal-attribution:${i}`,
			home,
			away,
			recordTrajectory: "none",
		});
		const elite = result.boxScore.teams[0].players.find(
			(p) => p.pid === home.players[0].pid,
		);
		rows.push({ s: elite?.stl ?? 0, m: elite?.min ?? 0 });
	}
	return rows;
};

const elite = run(95, 25);
const uniforme = run(60, 60);
const rate = (rows) =>
	(rows.reduce((a, r) => a + r.s, 0) /
		Math.max(
			rows.reduce((a, r) => a + r.m, 0),
			1,
		)) *
	100;

const e = rate(elite);
const u = rate(uniforme);

// Bootstrap appie : les deux bras partagent la graine i, on re-echantillonne les
// paires ensemble pour ne pas casser l'appariement.
const draws = [];
for (let b = 0; b < 4000; b++) {
	let es = 0;
	let em = 0;
	let us = 0;
	let um = 0;
	for (let i = 0; i < GAMES; i++) {
		const j = Math.floor(Math.random() * GAMES);
		es += elite[j].s;
		em += elite[j].m;
		us += uniforme[j].s;
		um += uniforme[j].m;
	}
	draws.push(es / em / (us / um));
}
draws.sort((a, b) => a - b);

console.log(
	JSON.stringify({
		games: GAMES,
		elite: Number(e.toFixed(3)),
		uniforme: Number(u.toFixed(3)),
		ratio: Number((e / u).toFixed(3)),
		ic95: [
			Number(draws[Math.floor(0.025 * draws.length)].toFixed(3)),
			Number(draws[Math.floor(0.975 * draws.length)].toFixed(3)),
		],
	}),
);
