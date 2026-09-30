/**
 * Mesure la continuite de mouvement des 10 joueurs dans le MOTEUR (pas le rendu).
 *
 * Question : les « joueurs figes » viennent-ils de l'horloge de rendu (defaut
 * corrige par PlaybackClock) ou du moteur lui-meme (positions immobiles) ?
 *
 * Sortie par graine :
 *  - part de frames ou un joueur donne ne bouge pas (< 1 cm) ;
 *  - part de frames ou les 10 joueurs sont immobiles ;
 *  - PLUS LONGUE serie consecutive immobile (joueur seul / 10 sur 10), en
 *    secondes de temps de jeu : c'est elle qui se voit a l'ecran.
 */
import { MatchSimulation } from "../engine/src/simulation.ts";
import { syntheticTeams } from "../engine/src/synthetic.ts";

const SEEDS = (process.env.SEEDS ?? "7,21,99").split(",").map(Number);
/**
 * Seuil « visuellement fige ». A 4x (rythme play-by-play ~243 ticks/s), un
 * frame de rendu avance d'environ 4 ticks ; sur un parquet de ~1600 px (57 px/m)
 * une immobilite < 0,5 px par frame correspond a ~2 mm par tick.
 */
const STILL = process.env.STILL ? Number(process.env.STILL) : 0.002;
const TICKS_PER_SECOND = 60;

const run = (seed) => {
	const { home, away } = syntheticTeams(seed, 60);
	const sim = new MatchSimulation({
		seed: `motion:${seed}`,
		home,
		away,
		recordTrajectory: "full",
	}).run();
	const frames = sim.trajectory ?? [];

	let staticPlayerFrames = 0;
	let allStaticFrames = 0;
	let worstAllStaticRun = 0;
	let allStaticRun = 0;
	const playerRun = new Map();
	const playerWorst = new Map();

	for (let i = 1; i < frames.length; i += 1) {
		const previous = frames[i - 1];
		const current = frames[i];
		let moving = 0;

		for (const player of current.players) {
			const before = previous.players.find((p) => p.pid === player.pid);
			const moved = before
				? Math.hypot(player.x - before.x, player.y - before.y)
				: Number.POSITIVE_INFINITY;
			const runLength = playerRun.get(player.pid) ?? 0;

			if (moved < STILL) {
				staticPlayerFrames += 1;
				playerRun.set(player.pid, runLength + 1);
				playerWorst.set(
					player.pid,
					Math.max(playerWorst.get(player.pid) ?? 0, runLength + 1),
				);
			} else {
				playerRun.set(player.pid, 0);
				moving += 1;
			}
		}

		if (moving === 0) {
			allStaticFrames += 1;
			allStaticRun += 1;
			worstAllStaticRun = Math.max(worstAllStaticRun, allStaticRun);
		} else {
			allStaticRun = 0;
		}
	}

	const framesCount = Math.max(1, frames.length - 1);
	const playersCount = Math.max(1, frames[0]?.players.length ?? 1);
	console.log(
		JSON.stringify({
			seed,
			frames: frames.length,
			staticPlayerFrameRatio: +(
				staticPlayerFrames /
				(framesCount * playersCount)
			).toFixed(4),
			allStaticFrameRatio: +(allStaticFrames / framesCount).toFixed(4),
			worstAllStaticSeconds: +(worstAllStaticRun / TICKS_PER_SECOND).toFixed(2),
			worstPlayerStaticSeconds: +(
				Math.max(0, ...playerWorst.values()) / TICKS_PER_SECOND
			).toFixed(2),
		}),
	);
};

for (const seed of SEEDS) {
	run(seed);
}
