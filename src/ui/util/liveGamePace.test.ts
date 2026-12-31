import { describe, expect, test } from "vitest";
import {
	initialPaceFromSchedule,
	nextPlayTick,
	paceFromSpan,
	paceLabel,
	PaceEstimator,
	playDelayMs,
	scheduleSpan,
} from "./liveGamePace.ts";

/**
 * Le rythme du play-by-play est la cle du rendu 2D en direct : cale sur la
 * vitesse demandee, le rendu se fige a chaque arret (85 % du temps mesure).
 */
describe("PaceEstimator", () => {
	/** Arrets realistes : un toutes les 1116 ms, ~271 ticks moteur (4,5 s). */
	const STOP_MS = 1116;
	const TICKS_PER_STOP = 271;

	test("mesure le rythme sur une fenetre glissante d'arrets", () => {
		const estimator = new PaceEstimator();
		expect(estimator.push(0, 0)).toBeNull();

		let wallMs = 0;
		let tick = 0;
		for (let stop = 0; stop < 12; stop++) {
			wallMs += STOP_MS;
			tick += TICKS_PER_STOP;
			estimator.push(tick, wallMs);
		}

		expect(estimator.pace).toBeCloseTo((TICKS_PER_STOP / STOP_MS) * 1000, 0);
		expect(estimator.stopsSeen).toBe(13);
		// La fenetre ne garde que les arrets des 8 dernieres secondes.
		expect(estimator.samplesUsed).toBeGreaterThan(2);
		expect(estimator.samplesUsed).toBeLessThan(13);
	});

	test("ignore les echantillons non significatifs (doublon, rembobinage, trou)", () => {
		const estimator = new PaceEstimator();
		let wallMs = 0;
		let tick = 0;
		for (let stop = 0; stop < 12; stop++) {
			wallMs += STOP_MS;
			tick += TICKS_PER_STOP;
			estimator.push(tick, wallMs);
		}
		const measured = estimator.pace;
		const samples = estimator.samplesUsed;

		// Deux plays du meme evenement moteur (meme tick) : la fenetre de mesure
		// ne doit pas etre cassee, sinon le rythme ne se stabilise jamais.
		estimator.push(tick, wallMs + 20);
		expect(estimator.samplesUsed).toBe(samples);
		expect(estimator.pace).toBe(measured);

		// Rembobinage : le tick recule, la fenetre repart de zero, mais le
		// dernier rythme connu est conserve (pas de retour en lecture libre, qui
		// figerait le rendu le temps de la nouvelle mesure).
		estimator.push(100, wallMs + 1000);
		expect(estimator.samplesUsed).toBe(1);
		expect(estimator.pace).toBe(measured);

		// Pause longue (onglet inactif) : meme comportement.
		estimator.push(200, wallMs + 1000 + 30000);
		expect(estimator.samplesUsed).toBe(1);
		expect(estimator.pace).toBe(measured);

		// La serie d'arrets reprend : le rythme est remesure.
		let resumedWallMs = wallMs + 1000 + 30000;
		let resumedTick = 200;
		for (let stop = 0; stop < 6; stop++) {
			resumedWallMs += STOP_MS;
			resumedTick += TICKS_PER_STOP;
			estimator.push(resumedTick, resumedWallMs);
		}
		expect(estimator.pace).toBeCloseTo((TICKS_PER_STOP / STOP_MS) * 1000, 0);
	});

	test("reset() garde le dernier rythme, clear() efface tout", () => {
		const estimator = new PaceEstimator();
		for (const [tick, wallMs] of [
			[0, 0],
			[TICKS_PER_STOP, STOP_MS],
			[2 * TICKS_PER_STOP, 2 * STOP_MS],
		] as const) {
			estimator.push(tick, wallMs);
		}
		expect(estimator.pace).toBeCloseTo(242.8, 0);

		estimator.reset();
		expect(estimator.pace).toBeCloseTo(242.8, 0);
		expect(estimator.samplesUsed).toBe(0);

		estimator.clear();
		expect(estimator.pace).toBeNull();
		expect(estimator.stopsSeen).toBe(0);
	});
});

describe("initialPaceFromSchedule", () => {
	const entries = (stops: number, ticksPerStop = 271) => {
		const list: { tick?: number }[] = [{}, { tick: undefined }];
		for (let stop = 0; stop < stops; stop++) {
			list.push({ tick: stop * ticksPerStop });
		}
		return list;
	};

	test("deduit le rythme du calendrier complet du play-by-play", () => {
		const pace = initialPaceFromSchedule(entries(300), 1116);
		expect(pace).toBeCloseTo((271 / 1116) * 1000, 0);
	});

	test("les entrees sans tick (init, stats) sont ignorees", () => {
		const withNoise = entries(300).concat([{}, {}, {}]);
		expect(initialPaceFromSchedule(withNoise, 1116)).toBeCloseTo(
			initialPaceFromSchedule(entries(300), 1116)!,
			3,
		);
	});

	test("calendrier trop court ou duree invalide : pas d'estimation", () => {
		expect(initialPaceFromSchedule(entries(3), 1116)).toBeNull();
		expect(initialPaceFromSchedule(entries(300), 0)).toBeNull();
		expect(initialPaceFromSchedule(entries(300), Number.NaN)).toBeNull();
		// Un match sans arret (tous les ticks egaux) n'apprend rien.
		expect(
			initialPaceFromSchedule(new Array(50).fill({ tick: 7 }), 1116),
		).toBeNull();
	});
});

describe("paceLabel", () => {
	test("libelle court pour les logs", () => {
		expect(paceLabel(240, 60)).toBe("4.0 s de jeu / s murale");
		expect(paceLabel(null, 60)).toBe("rythme inconnu");
	});
});

describe("planification en temps de jeu", () => {
	test("nextPlayTick trouve le prochain play textuel sans consommer", () => {
		const events = [
			{ type: "init" },
			{ type: "stat", s: "pts" },
			{ type: "timeouts" },
			{ type: "period", tick: 720, clock: 0 },
			{ type: "fgaAtRim", tick: 800 },
		];
		const copy = events.slice();
		expect(nextPlayTick(events)).toBe(720);
		expect(events.length).toBe(copy.length);
		expect(nextPlayTick(events, 4)).toBe(800);
		// Moteur natif (sans tick) : pas de planification en temps de jeu.
		expect(nextPlayTick([{ type: "stat" }, { type: "fg" }])).toBeNull();
		expect(nextPlayTick([])).toBeNull();
	});

	test("scheduleSpan et paceFromSpan : rythme constant du calendrier", () => {
		const entries = [
			{},
			{ tick: 1000 },
			{ tick: 4000 },
			{ tick: 4400 },
			{ tick: 12000 },
		];
		const span = scheduleSpan(entries);
		expect(span).toEqual({ spanTicks: 11000, gaps: 3 });
		// Duree murale = gaps x duree d'un arret : meme volume qu'avant.
		expect(paceFromSpan(span.spanTicks, span.gaps, 1116)).toBeCloseTo(
			(11000 / (3 * 1116)) * 1000,
			0,
		);
		expect(paceFromSpan(0, 3, 1116)).toBeNull();
		expect(paceFromSpan(1000, 0, 1116)).toBeNull();
	});

	test("playDelayMs : delai proportionnel au temps de jeu, borne bas", () => {
		// 240 ticks/s : 600 ticks de jeu = 2,5 s murales.
		expect(
			playDelayMs({
				nextTick: 700,
				cursorTick: 100,
				pace: 240,
				fallbackMs: 1500,
			}),
		).toBeCloseTo(2500, 6);
		// Play deja derriere le curseur (resync) : delai minimal, pas de saut.
		expect(
			playDelayMs({
				nextTick: 100,
				cursorTick: 400,
				pace: 240,
				fallbackMs: 1500,
			}),
		).toBe(30);
		// Sans tick ni rythme (moteur natif) : cadence fixe.
		expect(
			playDelayMs({
				nextTick: null,
				cursorTick: 0,
				pace: null,
				fallbackMs: 1116,
			}),
		).toBe(1116);
	});
});
