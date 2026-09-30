/**
 * Verifie la correction du defaut "joueurs figes" (avant / apres).
 *
 * Simule la boucle du LiveGame : le play-by-play fournit un arret toutes les
 * `speedToMs(speed)` ms, chaque arret etant a un tick moteur donne. On compare
 * deux rendus :
 *  - AVANT : curseur cale sur `speed * ticksPerSecond`, borne par le tick du
 *    play-by-play (l'ancien pixiRenderer) ;
 *  - APRES : `PlaybackClock` alimentee par le rythme mesure (`PaceEstimator`).
 *
 * Sortie : part d'images figees, arret le plus long, avance maximale.
 */
import { MatchSimulation } from "/Users/mac/projects/games/zengm/zengm2d/engine/src/simulation.ts";
import { syntheticTeams } from "/Users/mac/projects/games/zengm/zengm2d/engine/src/synthetic.ts";
import { PlaybackClock } from "/Users/mac/projects/games/zengm/zengm2d/render/src/clock.ts";
import {
	initialPaceFromSchedule,
	PaceEstimator,
} from "../../src/ui/util/liveGamePace.ts";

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
const maxLeadSeconds = process.env.MAX_LEAD
	? Number(process.env.MAX_LEAD)
	: undefined;
const creepFactor = process.env.CREEP ? Number(process.env.CREEP) : undefined;
const pinGraceMs = process.env.GRACE ? Number(process.env.GRACE) : undefined;
const wallMsPerStop = 4000 / 1.2 ** speed;
const FRAME_MS = 1000 / 60;
const TICKS_PER_SECOND = 60;
const FROZEN_TICKS = 0.05;
const SLOW_TICKS = 0.5;

const run = (seed) => {
	const { home, away } = syntheticTeams(seed, 60);
	const sim = new MatchSimulation({ seed: `pace:${seed}`, home, away }).run();
	const stops = sim.events
		.filter((e) => STOP_TYPES.has(e.type))
		.map((e) => e.tick);
	const jumps = stops.slice(1).map((tick, index) => tick - stops[index]);
	const quantile = (values, q) => {
		const sorted = [...values].sort((a, b) => a - b);
		return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
	};
	console.log(
		JSON.stringify({
			seed,
			jumps: {
				min: Math.min(...jumps),
				p25: quantile(jumps, 0.25),
				median: quantile(jumps, 0.5),
				p75: quantile(jumps, 0.75),
				max: Math.max(...jumps),
			},
		}),
	);
	const targetAt = (wallMs) =>
		stops[Math.min(stops.length - 1, Math.floor(wallMs / wallMsPerStop))];
	const durationMs = stops.length * wallMsPerStop;

	// --- AVANT : rendu cale sur la vitesse demandee, borne par le play-by-play.
	let cursorOld = 0;
	let frozenOld = 0;
	let slowOld = 0;
	let stallOld = 0;
	let worstOld = 0;

	// --- APRES : horloge partagee, rythme mesure.
	const clock = new PlaybackClock({
		ticksPerSecond: TICKS_PER_SECOND,
		pace: initialPaceFromSchedule(
			stops.map((tick) => ({ tick })),
			wallMsPerStop,
		),
		maxLeadSeconds,
		creepFactor,
		pinGraceMs,
	});
	const paces = [];
	const estimator = new PaceEstimator({
		windowMs: process.env.WINDOW ? Number(process.env.WINDOW) : undefined,
	});
	clock.setTargetTick(0);
	let cursorNew = 0;
	let frozenNew = 0;
	let freezeNew = 0;
	let worstFreezeNew = 0;
	let worstFreezeAtMs = 0;
	let slowNew = 0;
	let stallNew = 0;
	let worstNew = 0;
	let maxLeadNew = 0;
	let frames = 0;
	const speeds = [];

	for (let wallMs = 0; wallMs < durationMs; wallMs += FRAME_MS) {
		const target = targetAt(wallMs);
		frames += 1;

		// AVANT
		const beforeOld = cursorOld;
		cursorOld = Math.min(
			target,
			cursorOld + (FRAME_MS / 1000) * speed * TICKS_PER_SECOND,
		);
		const deltaOld = cursorOld - beforeOld;
		if (deltaOld < FROZEN_TICKS) {
			frozenOld += 1;
		}
		if (deltaOld < SLOW_TICKS) {
			slowOld += 1;
			stallOld += FRAME_MS;
			worstOld = Math.max(worstOld, stallOld);
		} else {
			stallOld = 0;
		}

		// APRES
		const beforeNew = cursorNew;
		clock.setTargetTick(target);
		const pace = estimator.push(target, wallMs);
		if (pace !== null) {
			paces.push(pace);
			clock.setPace(pace);
		}
		cursorNew = clock.step(
			FRAME_MS,
			sim.performance?.ticks ?? stops.at(-1),
		).tick;
		const deltaNew = cursorNew - beforeNew;
		speeds.push(deltaNew);
		maxLeadNew = Math.max(maxLeadNew, cursorNew - target);
		if (deltaNew < FROZEN_TICKS) {
			frozenNew += 1;
			freezeNew += FRAME_MS;
			if (freezeNew > worstFreezeNew) {
				worstFreezeNew = freezeNew;
				worstFreezeAtMs = Math.round(wallMs);
			}
		} else {
			freezeNew = 0;
		}
		if (deltaNew < SLOW_TICKS) {
			slowNew += 1;
			stallNew += FRAME_MS;
			if (stallNew > worstNew) {
				worstNew = stallNew;
				if (process.env.TRACE) {
					console.log(
						JSON.stringify({
							wallMs: Math.round(wallMs),
							stallMs: Math.round(stallNew),
							target,
							cursor: +cursorNew.toFixed(1),
							lead: +(cursorNew - target).toFixed(1),
							pace: clock.pace && Math.round(clock.pace),
							pinnedMs: Math.round(clock.pinnedMs),
						}),
					);
				}
			}
		} else {
			stallNew = 0;
		}
	}

	return {
		seed,
		stops: stops.length,
		matchSeconds: Math.round(durationMs / 1000),
		pace: Math.round(estimator.pace ?? 0),
		frozenRatioBefore: +(frozenOld / frames).toFixed(3),
		frozenRatioAfter: +(frozenNew / frames).toFixed(3),
		slowRatioBefore: +(slowOld / frames).toFixed(3),
		slowRatioAfter: +(slowNew / frames).toFixed(3),
		worstFreezeMsAfter: Math.round(worstFreezeNew),
		worstFreezeAtMs,
		matchMs: Math.round(durationMs),
		worstSlowMsBefore: Math.round(worstOld),
		worstSlowMsAfter: Math.round(worstNew),
		medianSpeedRatio: +(
			quantile(speeds, 0.5) /
			((estimator.pace ?? 1) / (1000 / FRAME_MS))
		).toFixed(2),
		maxLeadSecondsAfter: Math.round(maxLeadNew / TICKS_PER_SECOND),
	};
};

for (const seed of [7, 21, 99]) {
	console.log(JSON.stringify(run(seed)));
}
