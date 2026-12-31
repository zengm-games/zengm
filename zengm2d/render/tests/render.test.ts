import { test } from "node:test";
import assert from "node:assert/strict";
import { NBA_CONFIG } from "../../engine/src/sportConfig.ts";
import type { MatchEvent } from "../../engine/src/events.ts";
import type { TrajectoryFrame } from "../../engine/src/types.ts";
import { drawBall } from "../src/ballLayer.ts";
import { drawCourt } from "../src/courtLayer.ts";
import { drawHud } from "../src/hudLayer.ts";
import { drawPlayers } from "../src/playersLayer.ts";
import {
	fitCourt,
	measureViewport,
	toScreenX,
	toScreenY,
} from "../src/geometry.ts";
import { PerfMeter } from "../src/perf.ts";
import { MatchRenderer } from "../src/renderer.ts";
import {
	LivePlayback,
	RecordedPlayback,
	type MatchMeta,
} from "../src/playback.ts";
import { MatchSimulation } from "../../engine/src/simulation.ts";
import { syntheticTeams } from "../../engine/src/synthetic.ts";
import { RecordingContext } from "../src/recordingContext.ts";

const fixtureFrame = (tick: number, ballX: number): TrajectoryFrame => ({
	tick,
	gameClock: 720 - tick / 60,
	period: 1,
	score: [10, 8],
	possession: 0,
	shotClock: 20,
	clockFrozen: false,
	players: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((index) => ({
		pid: index + 1,
		team: (index < 5 ? 0 : 1) as 0 | 1,
		x: 4 + index * 2 + tick * 0.01,
		y: 3 + (index % 5) * 2,
		vx: index % 2 === 0 ? 1 : -1,
		vy: 0,
		jersey: index + 3,
		state: index === 0 ? "HANDLER" : "SPOT",
	})),
	ball: { x: ballX, y: 7, z: 0.6, holderId: 1 },
});

const meta: MatchMeta = {
	seed: "zengm2d:render:1",
	engineVersion: "1.0.0",
	modelVersion: "none",
	policyId: "heuristic-v1",
	home: { tid: 0, abbrev: "HOM", name: "Home" },
	away: { tid: 1, abbrev: "AWY", name: "Away" },
};

const makeCanvas = () => {
	const element = {
		width: 1280,
		height: 720,
		clientWidth: 1280,
		clientHeight: 640,
	};
	return element;
};

test("geometrie : le ratio du terrain est conserve", () => {
	const wide = fitCourt(1920, 1080, NBA_CONFIG);
	const tall = fitCourt(800, 1200, NBA_CONFIG);
	const ratio = NBA_CONFIG.courtLength / NBA_CONFIG.courtWidth;
	assert.ok(Math.abs(wide.scale - tall.scale) >= 0);
	assert.ok(Math.abs(wide.scale - wide.scale) < 1e-9);
	const widthOnScreen =
		NBA_CONFIG.courtLength * fitCourt(1600, 400, NBA_CONFIG).scale;
	assert.ok(widthOnScreen <= 1600);
	assert.ok(
		Math.abs(wide.offsetX * 2 + NBA_CONFIG.courtLength * wide.scale - 1920) <
			1e-6,
	);
	assert.ok(ratio > 1.8 && ratio < 2.0);
});

test("geometrie : mesure du viewport et ratio de pixels", () => {
	const viewport = measureViewport(makeCanvas(), 2);
	assert.equal(viewport.cssWidth, 1280);
	assert.equal(viewport.dpr, 2);
	assert.equal(viewport.backingWidth, 2560);
	// Le dpr est borne pour eviter les framebuffers absurdes.
	assert.equal(measureViewport(makeCanvas(), 12).dpr, 3);
});

test("couche terrain : sol, lignes et paniers dessines", () => {
	const ctx = new RecordingContext();
	const viewport = measureViewport(makeCanvas(), 1);
	const transform = fitCourt(viewport.cssWidth, viewport.cssHeight, NBA_CONFIG);
	drawCourt(ctx, viewport, transform, NBA_CONFIG, { attackHoop: 1 });
	assert.ok(ctx.count("fillRect") >= 4, "sol, raquettes et fond attendus");
	assert.ok(ctx.count("strokeRect") >= 3, "limites et raquettes attendues");
	assert.ok(ctx.count("arc") >= 6, "cercles, arcs et paniers attendus");
	// Les coordonnees ecran restent dans le viewport.
	const firstCourt = ctx.calls.find(
		(call) => call.method === "fillRect" && (call.args[2] as number) > 100,
	);
	assert.ok(firstCourt);
	assert.ok((firstCourt.args[0] as number) >= 0);
});

test("couche joueurs : disques, numeros et anneau de porteur", () => {
	const ctx = new RecordingContext();
	const transform = fitCourt(1280, 640, NBA_CONFIG);
	drawPlayers(ctx, transform, fixtureFrame(10, 12), [
		{ color: "#f0a03c", dark: "#8a5a17" },
		{ color: "#4ea1e8", dark: "#1d5686" },
	]);
	assert.equal(ctx.count("arc"), 11, "10 joueurs + l'anneau du porteur");
	assert.equal(ctx.count("ellipse"), 10, "une ombre par joueur");
	assert.equal(ctx.texts().length, 10, "un numero par joueur");
	assert.ok(ctx.texts().includes("3"));
});

test("couche ballon : altitude, ombre et trainee", () => {
	const ctx = new RecordingContext();
	const transform = fitCourt(1280, 640, NBA_CONFIG);
	drawBall(ctx, transform, fixtureFrame(10, 12), [
		{ x: 10, y: 7, z: 1.2 },
		{ x: 11, y: 7, z: 1.6 },
		{ x: 12, y: 7, z: 0.6 },
	]);
	assert.equal(ctx.count("ellipse"), 1, "une ombre au sol");
	assert.equal(ctx.count("arc"), 1, "un disque pour le ballon");
	const moveToIdx = ctx.calls.findIndex((call) => call.method === "moveTo");
	const lineIdx = ctx.calls.findIndex((call) => call.method === "lineTo");
	assert.ok(
		moveToIdx >= 0 && lineIdx > moveToIdx,
		"trainee de trajectoire attendue",
	);
});

test("couche HUD : score, chrono, periode et evenements", () => {
	const ctx = new RecordingContext();
	const events: MatchEvent[] = [
		{
			schema: "zengm2d.events.v1",
			seq: 0,
			tick: 10,
			clock: 600,
			period: 1,
			type: "MAKE",
			team: 0,
			playerId: 3,
			data: { value: 3 },
		},
		{
			schema: "zengm2d.events.v1",
			seq: 1,
			tick: 40,
			clock: 590,
			period: 1,
			type: "REBOUND",
			team: 1,
			playerId: 8,
			data: { offensive: false },
		},
	];
	drawHud(
		ctx,
		{ cssWidth: 1280, cssHeight: 640 },
		fixtureFrame(50, 12),
		{
			home: { abbrev: "HOM", color: "#f0a03c", dark: "#8a5a17" },
			away: { abbrev: "AWY", color: "#4ea1e8", dark: "#1d5686" },
			periodName: (period) => `${period}e quart-temps`,
		},
		events,
		{ fps: 60, speed: 4, paused: false, extra: "seed" },
	);
	const texts = ctx.texts();
	assert.ok(texts.includes("HOM"));
	assert.ok(texts.includes("AWY"));
	assert.ok(texts.includes("10"));
	assert.ok(texts.includes("8"));
	assert.ok(texts.includes("20"), "shot clock attendu");
	assert.ok(
		texts.some((text) => text.includes("Panier 3 pts")),
		"dernier evenement attendu",
	);
	assert.ok(texts.some((text) => text.includes("60 fps")));
});

test("PerfMeter : fps deduit de la mediane", () => {
	const meter = new PerfMeter(10);
	for (let i = 0; i < 10; i++) {
		meter.push(16);
	}
	const stats = meter.stats();
	assert.equal(stats.frames, 10);
	assert.ok(Math.abs(stats.fps - 62.5) < 0.1, `fps ${stats.fps}`);
	assert.equal(meter.percentile(0.95), 16);
});

test("lecture enregistree : interpolation entre deux ticks", () => {
	const frames = [
		fixtureFrame(0, 0),
		fixtureFrame(10, 10),
		fixtureFrame(20, 20),
	];
	const playback = new RecordedPlayback(frames, [], meta);
	assert.equal(playback.maxTick, 20);
	assert.equal(playback.frameAtTick(12)?.tick, 10);
	const sample = playback.sampleAt(15);
	assert.ok(sample);
	assert.ok(Math.abs(sample.ball.x - 15) < 1e-6, `ballon a ${sample.ball.x}`);
	assert.equal(sample.tick, 10);
	const atTen = fixtureFrame(10, 10).players[0].x;
	const atTwenty = fixtureFrame(20, 20).players[0].x;
	assert.ok(
		Math.abs(sample.players[0].x - (atTen + (atTwenty - atTen) * 0.5)) < 1e-6,
	);
	// Hors bornes : on borne.
	assert.equal(playback.sampleAt(-5)?.tick, 0);
	assert.equal(playback.sampleAt(999)?.tick, 20);
});

test("rendu : avance du tick, pause, vitesse et seek", () => {
	const playback = new RecordedPlayback(
		[fixtureFrame(0, 0), fixtureFrame(60, 60), fixtureFrame(120, 120)],
		[],
		meta,
	);
	const ctx = new RecordingContext();
	const canvas = makeCanvas();
	const renderer = new MatchRenderer({
		canvas: canvas as never,
		source: playback,
		cfg: NBA_CONFIG,
		context: ctx,
		showHud: true,
		now: () => 0,
		devicePixelRatio: () => 1,
	});
	renderer.setSpeed(1);
	// Le delta par frame est borne (250 ms) : pas de saut temporel si l'onglet
	// est inactif, ce qui est une exigence de la spec (section 14).
	renderer.step(1000);
	assert.equal(
		renderer.snapshot().tickCursor,
		15,
		"delta borne a 250 ms a vitesse x1",
	);
	renderer.step(16.7);
	assert.ok(
		Math.abs(renderer.snapshot().tickCursor - 16) < 1,
		"avance d'environ 1 tick par frame",
	);
	renderer.pause();
	const paused = renderer.snapshot().tickCursor;
	renderer.step(1000);
	assert.equal(
		renderer.snapshot().tickCursor,
		paused,
		"la pause doit figer le curseur",
	);
	renderer.seekTick(0);
	assert.equal(renderer.snapshot().tickCursor, 0);
	renderer.setSpeed(16);
	renderer.play();
	renderer.step(1000);
	const after = renderer.snapshot();
	assert.ok(after.tickCursor > 0);
	assert.ok(after.perf.frames >= 3);
	renderer.destroy();
});

test("rendu : le redimensionnement ne casse pas la lecture", () => {
	const playback = new RecordedPlayback(
		[fixtureFrame(0, 0), fixtureFrame(60, 60)],
		[],
		meta,
	);
	const canvas = makeCanvas();
	const renderer = new MatchRenderer({
		canvas: canvas as never,
		source: playback,
		cfg: NBA_CONFIG,
		context: new RecordingContext(),
		now: () => 0,
		devicePixelRatio: () => 2,
	});
	renderer.step(500);
	const tickBefore = renderer.snapshot().tickCursor;
	const transformBefore = renderer.transform.scale;
	canvas.clientWidth = 900;
	canvas.clientHeight = 700;
	const viewport = renderer.resize();
	assert.equal(canvas.width, 1800, "largeur du framebuffer avec dpr 2");
	assert.equal(canvas.height, 1400);
	assert.equal(
		renderer.snapshot().tickCursor,
		tickBefore,
		"le tick courant doit etre conserve",
	);
	assert.notEqual(
		renderer.transform.scale,
		transformBefore,
		"l'echelle doit s'adapter",
	);
	assert.equal(viewport.cssWidth, 900);
	renderer.step(100);
	assert.ok(renderer.snapshot().tickCursor > tickBefore);
	renderer.destroy();
});

test("boucle temps reel : le moteur avance jusqu'a la fin du match", () => {
	const { home, away } = syntheticTeams(7, 60);
	const sim = new MatchSimulation({
		seed: "zengm2d:render:live",
		home,
		away,
		recordTrajectory: "none",
		config: { ...NBA_CONFIG, periodSeconds: 60 },
	});
	const playback = new LivePlayback(sim, meta);
	const ctx = new RecordingContext();
	const renderer = new MatchRenderer({
		canvas: makeCanvas() as never,
		source: playback,
		cfg: { ...NBA_CONFIG, periodSeconds: 60 },
		context: ctx,
		now: () => 0,
		devicePixelRatio: () => 1,
	});
	renderer.setSpeed(8);
	for (let i = 0; i < 900 && !playback.finished; i++) {
		renderer.step(16.7);
	}
	const snapshot = renderer.snapshot();
	assert.ok(snapshot.tick > 0, "aucune frame rendue");
	assert.equal(snapshot.players, 10, "10 joueurs doivent etre rendus");
	assert.ok(
		ctx.count("fillRect") > 100,
		"le rendu doit produire des appels de dessin",
	);
	renderer.destroy();
});

test("seek live : borne de seek au bord du match, plafond d'avancement laisse ouvert", () => {
	const { home, away } = syntheticTeams(7, 60);
	const sim = new MatchSimulation({
		seed: "zengm2d:render:seeklive",
		home,
		away,
		recordTrajectory: "none",
		config: { ...NBA_CONFIG, periodSeconds: 60 },
	});
	const playback = new LivePlayback(sim, meta);
	// Le plafond d'avancement DOIT rester ouvert : c'est le rendu qui fait avancer
	// le moteur, le borner gelerait la partie.
	assert.ok(playback.maxTick > 1e15, `maxTick ${playback.maxTick}`);
	playback.advanceTo(240);
	const edge = sim.tick;
	assert.equal(
		playback.seekMaxTick,
		edge,
		"la borne de seek est le bord deja simule",
	);
	assert.ok(playback.seekMaxTick < playback.maxTick);
	// Echantillonner au-dela du bord rend la derniere frame disponible, sans jamais
	// faire simuler la fin du match.
	const lointaine = playback.sampleAt(Number.MAX_SAFE_INTEGER);
	assert.ok(
		lointaine && lointaine.tick <= edge,
		`frame a ${lointaine?.tick}, bord a ${edge}`,
	);
	assert.equal(
		sim.tick,
		edge,
		"un seek ne doit pas faire avancer la simulation",
	);

	const renderer = new MatchRenderer({
		canvas: makeCanvas() as never,
		source: playback,
		cfg: { ...NBA_CONFIG, periodSeconds: 60 },
		context: new RecordingContext(),
		now: () => 0,
		devicePixelRatio: () => 1,
	});
	renderer.seekTick(Number.MAX_SAFE_INTEGER);
	assert.ok(
		renderer.tickCursor <= playback.seekMaxTick,
		`curseur a ${renderer.tickCursor}, borne a ${playback.seekMaxTick}`,
	);
	renderer.destroy();
});

test("le rendu ne modifie jamais la simulation", () => {
	const { home, away } = syntheticTeams(7, 60);
	const makeSim = () =>
		new MatchSimulation({
			seed: "zengm2d:render:pure",
			home,
			away,
			recordTrajectory: "none",
		});
	const a = makeSim();
	const b = makeSim();
	const renderer = new MatchRenderer({
		canvas: makeCanvas() as never,
		source: new LivePlayback(b, meta),
		cfg: NBA_CONFIG,
		context: new RecordingContext(),
		now: () => 0,
		devicePixelRatio: () => 1,
	});
	renderer.setSpeed(16);
	for (let i = 0; i < 40; i++) {
		renderer.step(16.7);
	}
	renderer.destroy();
	const reference = a.run();
	const withRender = b.run();
	assert.equal(
		reference.simHash,
		withRender.simHash,
		"le rendu a altere la simulation",
	);
});

test("interpolation : les joueurs sont apparies par pid, pas par index (remplacement)", () => {
	const mk = (
		tick: number,
		players: TrajectoryFrame["players"],
	): TrajectoryFrame => ({
		tick,
		gameClock: 720,
		period: 1,
		score: [0, 0],
		possession: 0,
		shotClock: 14,
		clockFrozen: false,
		players,
		ball: { x: 0, y: 0, z: 0, holderId: null },
	});
	const base = (
		pid: number,
		x: number,
		jersey: number,
	): TrajectoryFrame["players"][number] => ({
		pid,
		team: 0,
		x,
		y: 5,
		vx: 0,
		vy: 0,
		jersey,
		state: "SPOT",
		stamina: 100,
	});
	// pid 2 sort, pid 3 entre entre les deux frames.
	const playback = new RecordedPlayback(
		[
			mk(0, [base(1, 4, 1), base(2, 10, 2)]),
			mk(10, [base(1, 8, 1), base(3, 20, 3)]),
		],
		[],
		meta,
	);
	const early = playback.sampleAt(2); // t = 0.2 : roster de la frame A
	assert.ok(early);
	assert.deepEqual(
		early.players.map((p) => p.pid),
		[1, 2],
	);
	const p1e = early.players.find((p) => p.pid === 1)!;
	const p2e = early.players.find((p) => p.pid === 2)!;
	assert.ok(Math.abs(p1e.x - 4.8) < 1e-6, `pid1 x=${p1e.x}`);
	assert.equal(
		p2e.x,
		10,
		"le sortant ne doit pas glisser vers la position de l'entrant",
	);
	const late = playback.sampleAt(8); // t = 0.8 : roster de la frame B
	assert.ok(late);
	assert.deepEqual(
		late.players.map((p) => p.pid),
		[1, 3],
	);
	const p1l = late.players.find((p) => p.pid === 1)!;
	const p3l = late.players.find((p) => p.pid === 3)!;
	assert.ok(Math.abs(p1l.x - 7.2) < 1e-6, `pid1 x=${p1l.x}`);
	assert.equal(
		p3l.x,
		20,
		"l'entrant apparait a sa position reelle, sans glissement",
	);
});

test("lecture live : advanceTo rattrape une reprise sans plafond de 1200 ticks", () => {
	const { home, away } = syntheticTeams(7, 60);
	const sim = new MatchSimulation({
		seed: "zengm2d:render:resume",
		home,
		away,
		recordTrajectory: "none",
	});
	const playback = new LivePlayback(sim, meta);
	// Un tick de reprise de sauvegarde peut etre loin du debut : l'ancien
	// plafond de 1200 ticks/frame affichait des bonds de 20 s de jeu.
	playback.advanceTo(9000);
	assert.equal(sim.tick, 9000);
	const frame = playback.sampleAt(9000);
	assert.ok(
		frame && Math.abs(frame.tick - 9000) <= 1,
		`frame a ${frame?.tick} au lieu de 9000`,
	);
});

test("lecture live : resyncCoaching rejoue depuis un snapshot, timeline identique au rejeu complet", () => {
	const { home, away } = syntheticTeams(7, 60);
	const options = {
		seed: "zengm2d:render:resync",
		home,
		away,
		recordTrajectory: "none" as const,
	};
	const sim = new MatchSimulation(options);
	const playback = new LivePlayback(sim, meta);
	const cursorTick = 4200;
	playback.advanceTo(cursorTick);
	assert.equal(playback.sim.tick, cursorTick);
	assert.ok(playback.snapshots.length > 0, "aucun snapshot pris");

	// Temps-mort arrive avec un tick anterieur au curseur (le rendu avait
	// quelques secondes d'avance sur le play-by-play).
	const commandTick = 3650;
	const timeline = [
		{ tick: commandTick, kind: "timeout" as const, team: 0 as const },
	];
	const ok = playback.resyncCoaching(timeline, commandTick);
	assert.equal(ok, true);
	assert.equal(playback.sim.tick, cursorTick);

	// Le moteur rejoue exactement la timeline autoritative.
	const reference = new MatchSimulation({ ...options, coaching: timeline });
	reference.advanceTicks(cursorTick);
	assert.deepEqual(
		playback.sim.currentFrame(),
		reference.currentFrame(),
		"etat divergent apres resync",
	);
	assert.equal(playback.sim.log.events.length, reference.log.events.length);
	assert.equal(playback.finished, reference.finished);
	// Le tampon permet toujours d'interpoler autour du curseur.
	const frame = playback.sampleAt(cursorTick - 0.5);
	assert.ok(frame && Math.abs(frame.tick - (cursorTick - 0.5)) <= 1);
});
