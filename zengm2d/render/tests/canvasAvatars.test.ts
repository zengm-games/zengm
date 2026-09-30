import { test } from "node:test";
import assert from "node:assert/strict";
import { NBA_CONFIG } from "../../engine/src/sportConfig.ts";
import type { TrajectoryFrame } from "../../engine/src/types.ts";
import { AvatarAnimator } from "../src/avatar.ts";
import { drawPlayers } from "../src/playersLayer.ts";
import { drawBall } from "../src/ballLayer.ts";
import { fitCourt, toScreenX, toScreenY } from "../src/geometry.ts";
import { MatchRenderer } from "../src/renderer.ts";
import { RecordedPlayback, type MatchMeta } from "../src/playback.ts";
import { RecordingContext } from "../src/recordingContext.ts";

/**
 * Le repli sans WebGL doit montrer les memes avatars que la voie Pixi. Ce qui est
 * verifie ici est l'etat enregistre par le contexte (angles d'ellipse, centres de
 * cercle), jamais une image : un branchement oublie doit echouer.
 */

const transform = fitCourt(1280, 640, NBA_CONFIG);
const STYLES = [
	{ color: "#ff0000", dark: "#990000" },
	{ color: "#0000ff", dark: "#000099" },
] as const;

const frameOf = (
	players: Array<{
		pid: number;
		x: number;
		y: number;
		vx: number;
		vy: number;
		team?: 0 | 1;
		state?: string;
		stamina?: number;
	}>,
	ball: { x: number; y: number; z: number; holderId: number | null } = {
		x: 14,
		y: 7,
		z: 1,
		holderId: null,
	},
): TrajectoryFrame => ({
	tick: 600,
	gameClock: 600,
	period: 1,
	score: [10, 10],
	possession: 0,
	shotClock: 18,
	clockFrozen: false,
	players: players.map((p) => ({
		pid: p.pid,
		team: p.team ?? 0,
		x: p.x,
		y: p.y,
		vx: p.vx,
		vy: p.vy,
		jersey: p.pid,
		state: p.state ?? "SPOT",
		stamina: p.stamina ?? 100,
	})),
	ball,
});

const posesOf = (
	frame: TrajectoryFrame,
	animator: AvatarAnimator,
	dtSeconds = 1 / 6,
): Map<number, ReturnType<AvatarAnimator["update"]>> => {
	const out = new Map();
	for (const player of frame.players) {
		out.set(
			player.pid,
			animator.update(
				player.pid,
				{
					x: player.x,
					y: player.y,
					vx: player.vx,
					vy: player.vy,
					focusX: frame.ball.x,
					focusY: frame.ball.y,
					handling: frame.ball.holderId === player.pid,
				},
				dtSeconds,
			),
		);
	}
	return out;
};

/** Rotations dessinees pour des ellipses (contexte enregistreur). */
const ellipseRotations = (ctx: RecordingContext): number[] =>
	ctx.calls
		.filter((call) => call.method === "ellipse")
		.map((call) => call.args[4] as number);

const arcCenters = (ctx: RecordingContext): Array<[number, number]> =>
	ctx.calls
		.filter((call) => call.method === "arc")
		.map((call) => [call.args[0] as number, call.args[1] as number]);

test("canvas : le torse est oriente selon le cap reel du joueur", () => {
	const animator = new AvatarAnimator();
	// Deux joueurs qui avancent, l'un vers la droite, l'autre vers le bas.
	const frame = frameOf([
		{ pid: 1, x: 8, y: 7, vx: 4, vy: 0 },
		{ pid: 2, x: 16, y: 7, vx: 0, vy: 4 },
	]);
	// Cap converge (plusieurs images, comme en jeu).
	let poses = new Map();
	for (let i = 0; i < 30; i++) {
		poses = posesOf(frame, animator);
	}
	const ctx = new RecordingContext();
	drawPlayers(ctx, transform, frame, STYLES as never, { poses });

	const rotations = ellipseRotations(ctx);
	const heading1 = poses.get(1).heading;
	const heading2 = poses.get(2).heading;
	assert.ok(Math.abs(heading1) < 0.05, `cap 1 = ${heading1}`);
	assert.ok(Math.abs(heading2 - Math.PI / 2) < 0.05, `cap 2 = ${heading2}`);
	// Le joueur 1 a un torse a plat (rotation ~0), le joueur 2 un torse tourne.
	assert.ok(
		rotations.some((r) => Math.abs(r - heading1) < 1e-9),
		"aucune ellipse tournee au cap du joueur 1",
	);
	assert.ok(
		rotations.some((r) => Math.abs(r - heading2) < 1e-9),
		"aucune ellipse tournee au cap du joueur 2",
	);
});

test("canvas : les appuis suivent la foulée, et se figent a l'arret", () => {
	const running = frameOf([{ pid: 1, x: 8, y: 7, vx: 5, vy: 0 }]);
	const still = frameOf([{ pid: 1, x: 8, y: 7, vx: 0, vy: 0 }]);

	const animator = new AvatarAnimator();
	let firstPose;
	for (let i = 0; i < 40; i++) {
		firstPose = posesOf(running, animator).get(1);
	}
	const ctxA = new RecordingContext();
	drawPlayers(ctxA, transform, running, STYLES as never, {
		poses: new Map([[1, firstPose]]),
	});

	// Une autre phase de foulée, meme position : les appuis ont bouge.
	const advanced = { ...firstPose, stride: (firstPose.stride + 0.5) % 1 };
	advanced.footL = Math.sin(advanced.stride * Math.PI * 2) * 0.62;
	advanced.footR = -advanced.footL;
	const ctxB = new RecordingContext();
	drawPlayers(ctxB, transform, running, STYLES as never, {
		poses: new Map([[1, advanced]]),
	});
	assert.notDeepEqual(
		arcCenters(ctxA),
		arcCenters(ctxB),
		"les appuis ne dependent pas de la foulée",
	);

	// Joueur plante : la phase ne doit plus avancer, donc rien ne bouge.
	const idleAnimator = new AvatarAnimator();
	let idlePose;
	for (let i = 0; i < 60; i++) {
		idlePose = posesOf(still, idleAnimator).get(1);
	}
	const ctxC = new RecordingContext();
	const ctxD = new RecordingContext();
	drawPlayers(ctxC, transform, still, STYLES as never, {
		poses: new Map([[1, idlePose]]),
	});
	const after = posesOf(still, idleAnimator).get(1);
	drawPlayers(ctxD, transform, still, STYLES as never, {
		poses: new Map([[1, after]]),
	});
	assert.deepEqual(
		arcCenters(ctxC),
		arcCenters(ctxD),
		"un joueur plante a des appuis qui glissent",
	);
});

test("canvas : sans poses, le dessin historique en disques est conserve", () => {
	const frame = frameOf([
		{ pid: 1, x: 8, y: 7, vx: 4, vy: 0 },
		{ pid: 2, x: 12, y: 5, vx: -4, vy: 2, team: 1 },
	]);
	const legacy = new RecordingContext();
	drawPlayers(legacy, transform, frame, STYLES as never);
	// Seules les ombres sont dessinees, aucune rotation : comportement d'avant.
	const rotations = ellipseRotations(legacy);
	assert.equal(rotations.length, frame.players.length);
	assert.ok(
		rotations.every((r) => r === 0),
		`rotations inattendues : ${rotations}`,
	);
	// Un corps par joueur (arc) + rien de plus.
	assert.equal(arcCenters(legacy).length, frame.players.length);

	const withPoses = new RecordingContext();
	const poses = posesOf(frame, new AvatarAnimator());
	drawPlayers(withPoses, transform, frame, STYLES as never, { poses });
	assert.ok(ellipseRotations(withPoses).length > rotations.length);
	assert.ok(
		arcCenters(withPoses).length > frame.players.length,
		"tete et appuis doivent s'ajouter",
	);
});

test("canvas : le ballon porte est decalle a la main, pas sous le joueur", () => {
	const holder = { pid: 1, x: 10, y: 7, vx: 4, vy: 0 };
	const frame = frameOf([holder], { x: 10, y: 7, z: 1.05, holderId: 1 });
	const animator = new AvatarAnimator();
	let pose;
	for (let i = 0; i < 20; i++) {
		pose = posesOf(frame, animator).get(1);
	}
	const held = pose.ball;
	assert.ok(held, "le porteur doit avoir un ballon calcule");

	const heldCtx = new RecordingContext();
	drawBall(heldCtx, transform, frame, undefined, held);
	const centers = arcCenters(heldCtx);
	const engineX = toScreenX(transform, frame.ball.x);
	const engineY = toScreenY(transform, frame.ball.y);
	// Dessine a la main : aucun cercle au centre du porteur.
	assert.ok(
		centers.every(([cx, cy]) => Math.hypot(cx - engineX, cy - engineY) > 1),
		"le ballon est encore dessine sous le maillot",
	);
	assert.ok(
		centers.some(
			([cx, cy]) =>
				Math.abs(cx - toScreenX(transform, held!.x)) < 1e-6 &&
				Math.abs(
					cy - (toScreenY(transform, held!.y) - held!.z * transform.scale),
				) < 1e-6,
		),
		"le ballon n'est pas a la position calculee",
	);

	// Sans position calculee (ballon libre) : on suit la trajectoire du moteur.
	const freeFrame = frameOf([holder], { x: 18, y: 9, z: 2.4, holderId: null });
	const freeCtx = new RecordingContext();
	drawBall(freeCtx, transform, freeFrame);
	assert.ok(
		arcCenters(freeCtx).some(
			([cx, cy]) => Math.abs(cx - toScreenX(transform, 18)) < 1e-6,
		),
		"ballon libre doit suivre la frame",
	);
});

test("canvas : le renderer alimente reellement les poses", () => {
	const frames = [
		frameOf([{ pid: 1, x: 8, y: 7, vx: 5, vy: 0 }]),
		frameOf([{ pid: 1, x: 12, y: 7, vx: 5, vy: 0 }]),
		frameOf([{ pid: 1, x: 16, y: 7, vx: 0, vy: 5 }]),
	];
	frames.forEach((frame, index) => {
		frame.tick = index * 30;
	});
	const playback = new RecordedPlayback(frames, [], {
		seed: "zengm2d:canvas:1",
		engineVersion: "1.1.0",
		modelVersion: "none",
		policyId: "heuristic-v1",
		home: { tid: 0, abbrev: "HOM", name: "Home" },
		away: { tid: 1, abbrev: "AWY", name: "Away" },
	} satisfies MatchMeta);
	const ctx = new RecordingContext();
	const canvas = {
		width: 1280,
		height: 640,
		clientWidth: 1280,
		clientHeight: 640,
	};
	const renderer = new MatchRenderer({
		canvas: canvas as never,
		source: playback,
		cfg: NBA_CONFIG,
		context: ctx,
		showHud: false,
		now: () => 0,
		devicePixelRatio: () => 1,
	});
	renderer.setSpeed(2);
	renderer.step(16.7);
	renderer.step(16.7);

	const pose = renderer.poses.get(1);
	assert.ok(pose, "le renderer n'a calcule aucune pose");
	assert.ok(Number.isFinite(pose.heading) && Number.isFinite(pose.stride));
	// Ce que le renderer a calcule est bien ce qui a ete dessine.
	assert.ok(
		ellipseRotations(ctx).some(
			(rotation) => Math.abs(rotation - pose.heading) < 1e-9,
		),
		"la pose calculee n'atteint pas le contexte de dessin",
	);

	// Retour en arriere (seek) : rien ne devient non fini, la memoire repart.
	renderer.seekTick(0);
	const afterSeek = renderer.poses.get(1);
	assert.ok(afterSeek && Number.isFinite(afterSeek.heading));
	renderer.step(16.7);
	assert.ok(Number.isFinite(renderer.poses.get(1).heading));
});

/**
 * Les marques de role doivent sortir du contexte, pas seulement d'une table :
 * un branchement oublie dans l'un des deux renderers doit echouer ici.
 */
const arcRadii = (ctx: RecordingContext): number[] =>
	ctx.calls.filter((c) => c.method === "arc").map((c) => c.args[2] as number);

const drawnWith = (
	state: string,
): { ctx: RecordingContext; radii: number[] } => {
	const animator = new AvatarAnimator();
	const frame = frameOf([{ pid: 1, x: 8, y: 7, vx: 4, vy: 0, state }]);
	let poses = new Map();
	for (let i = 0; i < 20; i++) {
		poses = posesOf(frame, animator);
	}
	const ctx = new RecordingContext();
	drawPlayers(ctx, transform, frame, STYLES as never, { poses });
	return { ctx, radii: arcRadii(ctx) };
};

test("canvas : SCREEN ajoute un halo, CUT une trainee de trois marques", () => {
	const spot = drawnWith("SPOT");
	const screen = drawnWith("SCREEN");
	const cut = drawnWith("CUT");
	assert.equal(
		screen.radii.length,
		spot.radii.length + 1,
		"le halo d'ecran n'est pas dessine",
	);
	assert.ok(
		Math.max(...screen.radii) > Math.max(...spot.radii) * 1.3,
		"le halo n'est pas plus large que le joueur",
	);
	assert.equal(
		cut.radii.length,
		spot.radii.length + 3,
		"la trainee de coupe n'est pas dessinee",
	);
	// Trois marques DERIERE le joueur (cap vers +x) et sur son axe : les appuis
	// aussi peuvent passer derriere, mais ils sont decales de part et d'autre.
	const behind = (ctx: RecordingContext): number => {
		const sx = toScreenX(transform, 8);
		const sy = toScreenY(transform, 7);
		return ctx.calls.filter(
			(c) =>
				c.method === "arc" &&
				(c.args[0] as number) < sx - 4 &&
				Math.abs((c.args[1] as number) - sy) < 1,
		).length;
	};
	assert.equal(behind(spot.ctx), 0, "un joueur place laisse deja une trainee");
	assert.equal(
		behind(cut.ctx),
		3,
		"la trainee de coupe n'est pas dans le dos du joueur",
	);
});

test("canvas : la pression defensive se dessine, pas le jeu place", () => {
	const spot = drawnWith("SPOT");
	const contest = drawnWith("CONTEST");
	const white = contest.ctx.calls.filter(
		(c) => c.strokeStyle === "rgba(255,255,255,0.35)",
	);
	assert.ok(white.length > 0, "aucun anneau de contestation dessine");
	assert.equal(
		spot.ctx.calls.filter((c) => c.strokeStyle === "rgba(255,255,255,0.35)")
			.length,
		0,
		"un joueur place porte un anneau de pression",
	);
});
