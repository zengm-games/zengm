// Mesure l'effet de la fatigue sur le deplacement, par periode, en comparemant le
// MEME joueur a deux niveaux d'endurance sur les memes graines. Le box score est
// trop bruitant pour cela (60 matchs appariez ne sortent rien de significatif) :
// la distance parcourue par minute de jeu est la quantite que la fatigue mord.
import { MatchSimulation } from "../src/simulation.ts";
import { syntheticTeams } from "../src/synthetic.ts";

const games = Number(process.argv[2] ?? 6);
const forced = [20, 50, 90];

const digest = (endu) => {
	const perPeriod = [[], [], [], []];
	for (let g = 0; g < games; g++) {
		const { home, away } = syntheticTeams(7, 60);
		for (const p of home.players) {
			p.ratings[4] = endu;
		}
		const sim = new MatchSimulation({
			seed: `zengm2d:fatigue-move:${g}`,
			home,
			away,
			recordTrajectory: 12,
		});
		sim.run();
		const result = sim.run();
		// Distance cumulee par periode pour les cinq titulaires domicile.
		const acc = new Map();
		let lastPeriod = 1;
		for (const frame of result.trajectory) {
			if (frame.period !== lastPeriod) {
				lastPeriod = frame.period;
			}
			const slot = Math.min(3, frame.period - 1);
			for (const q of frame.players) {
				if (q.team !== 0 || q.idx > 4) continue;
				const prev = acc.get(q.pid);
				const d = prev ? Math.hypot(q.x - prev.x, q.y - prev.y) : 0;
				const e = acc.get(q.pid) ?? { x: q.x, y: q.y, dist: [0, 0, 0, 0] };
				e.dist[slot] += d;
				e.x = q.x;
				e.y = q.y;
				acc.set(q.pid, e);
			}
		}
		// 12 = un frame sur 12 ticks -> 5 frames/s ; l'echantillonnage sous-estime
		// la distance reelle, mais le biais est identique d'un camp a l'autre.
		for (const e of acc.values()) {
			for (let i = 0; i < 4; i++) perPeriod[i].push(e.dist[i]);
		}
	}
	const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
	const per = perPeriod.map(mean);
	// Ratio sur les totaux d'equipe : le ratio par joueur est fausse (un
	// remplacant entree en P4 a un P1 quasi nul, ce qui explode le quotient).
	return { perPeriod: per, lateVsEarly: per[3] / per[0] };
};

const rows = forced.map((endu) => ({ endu, ...digest(endu) }));
console.log(
	`distance cumulee par periode (unites d'echantillon, ${games} matchs, 5 titulaires)`,
);
console.log("endu   P1     P2     P3     P4    P4/P1");
for (const r of rows) {
	console.log(
		String(r.endu).padEnd(6) +
			r.perPeriod.map((v) => v.toFixed(1).padEnd(6)).join("") +
			r.lateVsEarly.toFixed(3),
	);
}
const base = rows[1];
console.log("\nrelative a endu 50 :");
for (const r of rows) {
	console.log(
		`  endu ${r.endu}: P4 ${(((r.perPeriod[3] - base.perPeriod[3]) / base.perPeriod[3]) * 100).toFixed(1)}%  P4/P1 ${((r.lateVsEarly / base.lateVsEarly - 1) * 100).toFixed(1)}%`,
	);
}
