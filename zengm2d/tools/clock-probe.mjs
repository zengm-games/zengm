/**
 * Verifie le tempo du rendu live (direct) : arrets du play-by-play irreguliers
 * en temps de jeu, horloge constante.
 *
 * Simule la boucle du LiveGame :
 *  - AVANT : un play toutes les `speedToMs(speed)` ms, curseur 2D cale sur la
 *    vitesse demandee puis borne par le tick du play (l'ancien defaut : figé).
 *  - APRES : chaque play est planifie en TEMPS DE JEU (`deltaTicks / rythme`) et
 *    le curseur avance au rythme constant ; il arrive sur le tick du play quand
 *    le minuteur echoue. On mesure la modulation de vitesse qui reste.
 *
 * Sortie : part d'images figees/sautees, modulation de vitesse, sauts.
 */
import { MatchSimulation } from "/Users/mac/projects/games/zengm/zengm2d/engine/src/simulation.ts";
import { syntheticTeams } from "/Users/mac/projects/games/zengm/zengm2d/engine/src/synthetic.ts";
import { PlaybackClock } from "/Users/mac/projects/games/zengm/zengm2d/render/src/clock.ts";
import { paceFromSpan, scheduleSpan } from "../../src/ui/util/liveGamePace.ts";

const STOP_TYPES = new Set([
	"PERIOD_START",
	"OVERTIME_START",
	"SHOT",
	"MAKE",
	"MISS",
	"BLOCK",
	"REBOUND",
	"STEAL",
	"TURNOVER",
	"FOUL",
	"INJURY",
	"SUBSTITUTION",
	"FINAL",
]);

const speed = Number(process.env.SPEED ?? 7);
const wallMsPerStop = 4000 / 1.2 ** speed;
const FRAME_MS = 1000 / 60;
const TICKS_PER_SECOND = 60;
const FROZEN_TICKS = 0.05;
const SLOW_TICKS = 0.5;

const quantile = (values, q) => {
	const sorted = [...values].sort((a, b) => a - b);
	return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
};

const run = (seed) => {
	const { home, away } = syntheticTeams(seed, 60);
	const sim = new MatchSimulation({ seed: `pace:${seed}`, home, away }).run();
	const stops = sim.events
		.filter((e) => STOP_TYPES.has(e.type))
		.map((e) => e.tick);
	const span = scheduleSpan(stops.map((tick) => ({ tick })));
	const rate = paceFromSpan(span.spanTicks, span.gaps, wallMsPerStop);
	const jumps = stops.slice(1).map((tick, index) => tick - stops[index]);

	// --- AVANT : un play a cadence murale fixe, curseur borne par le play.
	let cursorOld = 0;
	let frozenOld = 0;
	const durationMs = stops.length * wallMsPerStop;
	for (let wallMs = 0; wallMs < durationMs; wallMs += FRAME_MS) {
		const target =
			stops[Math.min(stops.length - 1, Math.floor(wallMs / wallMsPerStop))];
		const before = cursorOld;
		cursorOld = Math.min(
			target,
			cursorOld + (FRAME_MS / 1000) * speed * TICKS_PER_SECOND,
		);
		if (cursorOld - before < FROZEN_TICKS) frozenOld += 1;
	}

	// --- APRES : play planifie quand le curseur atteint son tick.
	const clock = new PlaybackClock({
		ticksPerSecond: TICKS_PER_SECOND,
		pace: rate,
	});
	let nextIdx = 0;
	let nextWallMs = (stops[0] / rate) * 1000;
	let lastTarget = 0;
	const endMs = (stops.at(-1) / rate) * 1000 + 250;
	const ratios = [];
	const leads = [];
	let seeks = 0;
	let frozenNew = 0;
	let frames = 0;

	for (let wallMs = 0; wallMs < endMs; wallMs += FRAME_MS) {
		while (nextIdx < stops.length && wallMs >= nextWallMs) {
			const tick = stops[nextIdx];
			if (clock.setTargetTick(tick)) seeks += 1;
			lastTarget = tick;
			nextIdx += 1;
			if (nextIdx < stops.length) {
				const delta = Math.max(0, stops[nextIdx] - clock.cursor);
				nextWallMs = wallMs + Math.max(30, (delta / rate) * 1000);
			}
		}
		const before = clock.cursor;
		clock.step(FRAME_MS, stops.at(-1) + 1e6);
		const delta = clock.cursor - before;
		ratios.push(delta / (rate * (FRAME_MS / 1000)));
		leads.push((clock.cursor - lastTarget) / TICKS_PER_SECOND);
		frames += 1;
		if (delta < FROZEN_TICKS) frozenNew += 1;
	}

	return {
		seed,
		stops: stops.length,
		pace: Math.round(rate),
		gameSecondsPerStop: {
			p25: +(quantile(jumps, 0.25) / 60).toFixed(1),
			median: +(quantile(jumps, 0.5) / 60).toFixed(1),
			p75: +(quantile(jumps, 0.75) / 60).toFixed(1),
			max: +(Math.max(...jumps) / 60).toFixed(1),
		},
		matchSeconds: Math.round(endMs / 1000),
		frozenRatioBefore: +(frozenOld / frames).toFixed(3),
		frozenRatioAfter: +(frozenNew / frames).toFixed(3),
		speedRatio: {
			min: +Math.min(...ratios).toFixed(2),
			p05: +quantile(ratios, 0.05).toFixed(2),
			median: +quantile(ratios, 0.5).toFixed(2),
			p95: +quantile(ratios, 0.95).toFixed(2),
			max: +Math.max(...ratios).toFixed(2),
		},
		seeks,
		leadSecondsMedian: +quantile(leads, 0.5).toFixed(1),
	};
};

for (const seed of [7, 21, 99]) {
	console.log(JSON.stringify(run(seed)));
}
