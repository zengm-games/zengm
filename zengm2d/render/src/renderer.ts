/**
 * Boucle de rendu 2D temps reel (spec sections 10 et 15).
 *
 * Le rendu ne lit jamais l'etat interne du moteur : il consomme uniquement la
 * trajectoire et les evenements fournis par la source de lecture.
 */
import type { SportConfig } from "../../engine/src/sportConfig.ts";
import type { TrajectoryFrame } from "../../engine/src/types.ts";
import { drawBall, type TrailPoint } from "./ballLayer.ts";
import { drawCourt } from "./courtLayer.ts";
import type { CanvasContextLike } from "./context.ts";
import { PerfMeter } from "./perf.ts";
import { PlaybackClock } from "./clock.ts";
import { AvatarAnimator, type AvatarPose } from "./avatar.ts";
import {
	fitCourt,
	measureViewport,
	type CourtTransform,
	type Viewport,
} from "./geometry.ts";
import { drawHud, type HudMeta } from "./hudLayer.ts";
import { drawPlayers } from "./playersLayer.ts";
import type { PlaybackSource } from "./playback.ts";
import { THEME } from "./theme.ts";

export type CanvasLike = {
	width: number;
	height: number;
	clientWidth: number;
	clientHeight: number;
	getContext(type: "2d"): unknown;
	style?: { width?: string; height?: string };
};

export type MatchRendererOptions = {
	canvas: CanvasLike;
	source: PlaybackSource;
	cfg: SportConfig;
	context?: CanvasContextLike;
	speed?: number;
	/** Rythme mesure du play-by-play (ticks moteur par seconde murale). */
	pace?: number | null;
	showHud?: boolean;
	showTrails?: boolean;
	maxDeltaMs?: number;
	devicePixelRatio?: () => number;
	now?: () => number;
	requestFrame?: (callback: (time: number) => void) => number;
	cancelFrame?: (handle: number) => void;
	periodName?: (period: number) => string;
	colors?: { home: string; homeDark: string; away: string; awayDark: string };
};

export type RendererSnapshot = {
	tick: number;
	tickCursor: number;
	score: [number, number];
	period: number;
	gameClock: number;
	shotClock: number;
	possession: number | null;
	players: number;
	playing: boolean;
	paused: boolean;
	speed: number;
	finished: boolean;
	perf: ReturnType<PerfMeter["stats"]>;
	workMs: { avg: number; p95: number; max: number };
	viewport: { cssWidth: number; cssHeight: number; dpr: number };
};

const ASSUMED_FRAME_MS = 1000 / 60;

export class MatchRenderer {
	canvas: CanvasLike;
	ctx: CanvasContextLike;
	source: PlaybackSource;
	cfg: SportConfig;
	speed: number;
	/** Horloge partagee avec le renderer PixiJS (rythme + avance bornee). */
	clock: PlaybackClock;
	playing: boolean;
	showHud: boolean;
	showTrails: boolean;
	maxDeltaMs: number;
	tickCursor: number;
	viewport: Viewport;
	transform: CourtTransform;
	perf: PerfMeter;
	workSamples: number[];
	trail: TrailPoint[];
	handle: number | null;
	lastTimestamp: number | null;
	now: () => number;
	requestFrame: (callback: (time: number) => void) => number;
	cancelFrame: (handle: number) => void;
	devicePixelRatio: () => number;
	periodName: (period: number) => string;
	colors: { home: string; homeDark: string; away: string; awayDark: string };
	destroyed: boolean;
	/** Animation des avatars : memoire du mouvement, purement visuelle. */
	animator: AvatarAnimator;
	poses: Map<number, AvatarPose>;
	previousPoseTick: number;

	constructor(options: MatchRendererOptions) {
		this.canvas = options.canvas;
		const provided = options.context;
		this.ctx =
			provided ??
			(options.canvas.getContext("2d") as CanvasContextLike | null) ??
			(() => {
				throw new Error("Contexte 2D indisponible");
			})();
		this.source = options.source;
		this.cfg = options.cfg;
		this.speed = options.speed ?? 1;
		this.clock = new PlaybackClock({
			ticksPerSecond: options.cfg.ticksPerSecond,
			speed: this.speed,
			pace: options.pace ?? null,
		});
		this.playing = true;
		this.showHud = options.showHud ?? true;
		this.showTrails = options.showTrails ?? true;
		this.maxDeltaMs = options.maxDeltaMs ?? 250;
		this.tickCursor = 0;
		this.animator = new AvatarAnimator();
		this.poses = new Map();
		this.previousPoseTick = 0;
		this.viewport = measureViewport(options.canvas, 1);
		this.transform = fitCourt(
			this.viewport.cssWidth,
			this.viewport.cssHeight,
			this.cfg,
		);
		this.perf = new PerfMeter(240);
		this.workSamples = [];
		this.trail = [];
		this.handle = null;
		this.lastTimestamp = null;
		this.now =
			options.now ??
			(() =>
				typeof performance !== "undefined" ? performance.now() : Date.now());
		this.requestFrame =
			options.requestFrame ??
			((callback) =>
				typeof requestAnimationFrame !== "undefined"
					? requestAnimationFrame(callback)
					: (setTimeout(() => callback(this.now()), 16) as unknown as number));
		this.cancelFrame =
			options.cancelFrame ??
			((handle) => {
				if (typeof cancelAnimationFrame !== "undefined") {
					cancelAnimationFrame(handle);
				} else {
					clearTimeout(handle);
				}
			});
		this.devicePixelRatio =
			options.devicePixelRatio ??
			(() =>
				typeof window !== "undefined" && window.devicePixelRatio
					? window.devicePixelRatio
					: 1);
		this.periodName =
			options.periodName ??
			((period) =>
				period <= 4 ? `${period}e quart-temps` : `${period - 4}e prolongation`);
		this.colors = options.colors ?? {
			home: THEME.home,
			homeDark: THEME.homeDark,
			away: THEME.away,
			awayDark: THEME.awayDark,
		};
		this.destroyed = false;
		this.perf.reset(this.now());
		this.resize();
	}

	/** Recalcule le viewport : aucune remise a zero du tick courant. */
	resize(): Viewport {
		const viewport = measureViewport(this.canvas, this.devicePixelRatio());
		this.viewport = viewport;
		this.canvas.width = viewport.backingWidth;
		this.canvas.height = viewport.backingHeight;
		this.transform = fitCourt(viewport.cssWidth, viewport.cssHeight, this.cfg);
		if (typeof this.ctx.scale === "function") {
			this.ctx.scale(1, 1);
		}
		return viewport;
	}

	private hudMeta(): HudMeta {
		return {
			home: {
				abbrev: this.source.meta.home.abbrev,
				color: this.colors.home,
				dark: this.colors.homeDark,
			},
			away: {
				abbrev: this.source.meta.away.abbrev,
				color: this.colors.away,
				dark: this.colors.awayDark,
			},
			periodName: this.periodName,
		};
	}

	/** Une iteration de rendu : avance le curseur, echantillonne, dessine. */
	step(deltaMs: number, draw = true): void {
		const started = this.now();
		const delta = Math.max(0, Math.min(this.maxDeltaMs, deltaMs));
		if (this.playing) {
			const maxTick = this.source.finished
				? this.source.maxTick
				: Number.MAX_SAFE_INTEGER;
			const stepped = this.clock.step(delta, maxTick);
			this.tickCursor = stepped.tick;
			if (stepped.seek) {
				// Le play-by-play a saute (avance rapide, rembobinage) : la trainee
				// du ballon n'a plus de sens, on la vide.
				this.trail.length = 0;
			}
			if (this.source.finished && this.tickCursor >= maxTick) {
				this.tickCursor = maxTick;
				this.playing = false;
			}
			this.source.advanceTo(Math.ceil(this.tickCursor));
		}
		const frame = this.source.sampleAt(this.tickCursor);
		if (frame && draw) {
			this.drawFrame(frame);
		}
		this.perf.push(delta > 0 ? delta : ASSUMED_FRAME_MS);
		const workMs = this.now() - started;
		this.workSamples.push(workMs);
		if (this.workSamples.length > 240) {
			this.workSamples.shift();
		}
	}

	/**
	 * Avance l'animation des avatars d'une frame. Le pas de temps est mesure en
	 * secondes de JEU (delta de curseur), pas en temps mural : a x8 la foulee
	 * s'accelere avec le match au lieu de glisser. Un saut de curseur (seek, avance
	 * rapide) reinitialise la memoire : rien ne s'interpole a travers un trou.
	 */
	private updatePoses(frame: TrajectoryFrame): void {
		const dtSeconds =
			(this.tickCursor - this.previousPoseTick) / this.cfg.ticksPerSecond;
		this.previousPoseTick = this.tickCursor;
		if (dtSeconds < 0) {
			// Retour en arriere (seek, rembobinage) : la memoire du mouvement ne
			// vaut plus rien, on repart de la frame courante.
			this.animator.reset();
			this.poses.clear();
		}
		for (const player of frame.players) {
			const pose = this.animator.update(
				player.pid,
				{
					x: player.x,
					y: player.y,
					vx: player.vx,
					vy: player.vy,
					focusX: frame.ball.x,
					focusY: frame.ball.y,
					handling: frame.ball.holderId === player.pid,
					stamina: player.stamina,
					action: player.action,
					shotType: (player as { shotType?: string }).shotType,
					actionProgress: player.actionProgress,
					jumpZ: player.jumpZ,
					facing: player.facing,
					state: player.state,
				},
				dtSeconds,
			);
			this.poses.set(player.pid, pose);
		}
		this.animator.prune(frame.players.map((player) => player.pid));
	}

	drawFrame(frame: TrajectoryFrame): void {
		const attackHoop =
			frame.possession === null ? undefined : frame.possession === 0 ? 0 : 1;
		this.updatePoses(frame);
		this.ctx.save();
		drawCourt(
			this.ctx,
			this.viewport,
			this.transform,
			this.cfg,
			attackHoop === undefined
				? undefined
				: {
						attackHoop:
							// Le panier attaque depend du cote : camp 0 attaque a droite en 1re mi-temps.
							(frame.possession === 0
								? frame.period <= 2
									? 1
									: 0
								: frame.period <= 2
									? 0
									: 1) as 0 | 1,
					},
		);
		drawPlayers(
			this.ctx,
			this.transform,
			frame,
			[
				{ color: this.colors.home, dark: this.colors.homeDark },
				{ color: this.colors.away, dark: this.colors.awayDark },
			],
			{ poses: this.poses },
		);
		if (this.showTrails) {
			if (frame.ball.z > 0.6) {
				this.trail.push({ x: frame.ball.x, y: frame.ball.y, z: frame.ball.z });
				if (this.trail.length > 48) {
					this.trail.shift();
				}
			} else if (this.trail.length > 0) {
				this.trail.length = 0;
			}
		}
		const handlerBall =
			frame.ball.holderId === null
				? undefined
				: (this.poses.get(frame.ball.holderId)?.ball ?? undefined);
		drawBall(
			this.ctx,
			this.transform,
			frame,
			this.showTrails ? this.trail : undefined,
			handlerBall,
		);
		if (this.showHud) {
			const stats = this.perf.stats();
			drawHud(
				this.ctx,
				this.viewport,
				frame,
				this.hudMeta(),
				this.source.eventsUpTo(frame.tick),
				{
					fps: stats.fps,
					speed: this.speed,
					paused: !this.playing,
					extra: this.source.meta.seed,
				},
			);
		}
		this.ctx.restore();
	}

	play(): void {
		this.playing = true;
	}

	pause(): void {
		this.playing = false;
	}

	toggle(): void {
		this.playing = !this.playing;
	}

	setSpeed(speed: number): void {
		this.speed = Math.max(0.25, Math.min(16, speed));
		this.clock.setSpeed(this.speed);
	}

	/** Rythme du play-by-play (ticks moteur par seconde murale). */
	setPace(pace: number | null): void {
		this.clock.setPace(pace);
	}

	/**
	 * Horloge pilotee par le play-by-play (meme contrat que le renderer PixiJS).
	 * Retourne `true` si le curseur a ete repositionne.
	 */
	setTargetTick(tick: number | null): boolean {
		const seeked = this.clock.setTargetTick(tick);
		if (seeked) {
			this.tickCursor = this.clock.cursor;
			this.trail.length = 0;
		}
		return seeked;
	}

	seekTick(tick: number): void {
		const maxTick = this.source.seekMaxTick;
		this.tickCursor = Math.max(0, Math.min(maxTick, tick));
		this.clock.seek(this.tickCursor);
		this.trail.length = 0;
		const frame = this.source.sampleAt(this.tickCursor);
		if (frame) {
			this.drawFrame(frame);
		}
	}

	/** Rejoue depuis le debut (compatible avec une source enregistree). */
	restart(): void {
		this.seekTick(0);
		this.perf.reset(this.now());
		this.playing = true;
	}

	start(): void {
		if (this.handle !== null || this.destroyed) {
			return;
		}
		this.lastTimestamp = null;
		const loop = (timestamp: number) => {
			if (this.destroyed) {
				return;
			}
			const delta =
				this.lastTimestamp === null
					? ASSUMED_FRAME_MS
					: timestamp - this.lastTimestamp;
			this.lastTimestamp = timestamp;
			this.step(delta);
			this.handle = this.requestFrame(loop);
		};
		this.handle = this.requestFrame(loop);
	}

	stop(): void {
		if (this.handle !== null) {
			this.cancelFrame(this.handle);
			this.handle = null;
		}
	}

	destroy(): void {
		this.stop();
		this.destroyed = true;
	}

	snapshot(): RendererSnapshot {
		const frame = this.source.sampleAt(this.tickCursor);
		const work = this.workSamples.slice();
		work.sort((a, b) => a - b);
		return {
			tick: frame ? frame.tick : 0,
			tickCursor: Math.round(this.tickCursor * 1000) / 1000,
			score: frame ? frame.score : [0, 0],
			period: frame ? frame.period : 1,
			gameClock: frame ? frame.gameClock : 0,
			shotClock: frame ? frame.shotClock : 0,
			possession: frame ? frame.possession : null,
			players: frame ? frame.players.length : 0,
			playing: this.playing,
			paused: !this.playing,
			speed: this.speed,
			finished: this.source.finished,
			perf: this.perf.stats(),
			workMs: {
				avg:
					work.length > 0
						? Math.round(
								(work.reduce((a, b) => a + b, 0) / work.length) * 1000,
							) / 1000
						: 0,
				p95:
					work.length > 0
						? Math.round(
								work[
									Math.min(work.length - 1, Math.floor(work.length * 0.95))
								] * 1000,
							) / 1000
						: 0,
				max:
					work.length > 0 ? Math.round(work[work.length - 1] * 1000) / 1000 : 0,
			},
			viewport: {
				cssWidth: this.viewport.cssWidth,
				cssHeight: this.viewport.cssHeight,
				dpr: this.viewport.dpr,
			},
		};
	}
}
