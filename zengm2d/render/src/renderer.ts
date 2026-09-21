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
import { fitCourt, measureViewport, type CourtTransform, type Viewport } from "./geometry.ts";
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

	constructor(options: MatchRendererOptions) {
		this.canvas = options.canvas;
		const provided = options.context;
		this.ctx =
			provided ??
			((options.canvas.getContext("2d") as CanvasContextLike | null) ??
				(() => {
					throw new Error("Contexte 2D indisponible");
				})());
		this.source = options.source;
		this.cfg = options.cfg;
		this.speed = options.speed ?? 1;
		this.playing = true;
		this.showHud = options.showHud ?? true;
		this.showTrails = options.showTrails ?? true;
		this.maxDeltaMs = options.maxDeltaMs ?? 250;
		this.tickCursor = 0;
		this.viewport = measureViewport(options.canvas, 1);
		this.transform = fitCourt(this.viewport.cssWidth, this.viewport.cssHeight, this.cfg);
		this.perf = new PerfMeter(240);
		this.workSamples = [];
		this.trail = [];
		this.handle = null;
		this.lastTimestamp = null;
		this.now = options.now ?? (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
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
			(() => (typeof window !== "undefined" && window.devicePixelRatio ? window.devicePixelRatio : 1));
		this.periodName = options.periodName ?? ((period) => (period <= 4 ? `${period}e quart-temps` : `${period - 4}e prolongation`));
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
			home: { abbrev: this.source.meta.home.abbrev, color: this.colors.home, dark: this.colors.homeDark },
			away: { abbrev: this.source.meta.away.abbrev, color: this.colors.away, dark: this.colors.awayDark },
			periodName: this.periodName,
		};
	}

	/** Une iteration de rendu : avance le curseur, echantillonne, dessine. */
	step(deltaMs: number, draw = true): void {
		const started = this.now();
		const delta = Math.max(0, Math.min(this.maxDeltaMs, deltaMs));
		if (this.playing) {
			this.tickCursor += (delta / 1000) * this.speed * this.cfg.ticksPerSecond;
			const maxTick = this.source.finished ? this.source.maxTick : Number.MAX_SAFE_INTEGER;
			if (this.tickCursor >= maxTick) {
				this.tickCursor = maxTick;
				if (this.source.finished) {
					this.playing = false;
				}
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

	drawFrame(frame: TrajectoryFrame): void {
		const attackHoop = frame.possession === null ? undefined : (frame.possession === 0 ? 0 : 1);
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
							(frame.possession === 0 ? (frame.period <= 2 ? 1 : 0) : frame.period <= 2 ? 0 : 1) as 0 | 1,
					},
		);
		drawPlayers(this.ctx, this.transform, frame, [
			{ color: this.colors.home, dark: this.colors.homeDark },
			{ color: this.colors.away, dark: this.colors.awayDark },
		]);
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
		drawBall(this.ctx, this.transform, frame, this.showTrails ? this.trail : undefined);
		if (this.showHud) {
			const stats = this.perf.stats();
			drawHud(this.ctx, this.viewport, frame, this.hudMeta(), this.source.eventsUpTo(frame.tick), {
				fps: stats.fps,
				speed: this.speed,
				paused: !this.playing,
				extra: this.source.meta.seed,
			});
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
	}

	seekTick(tick: number): void {
		const maxTick = this.source.finished ? this.source.maxTick : Number.MAX_SAFE_INTEGER;
		this.tickCursor = Math.max(0, Math.min(maxTick, tick));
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
			const delta = this.lastTimestamp === null ? ASSUMED_FRAME_MS : timestamp - this.lastTimestamp;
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
				avg: work.length > 0 ? Math.round((work.reduce((a, b) => a + b, 0) / work.length) * 1000) / 1000 : 0,
				p95: work.length > 0 ? Math.round(work[Math.min(work.length - 1, Math.floor(work.length * 0.95))] * 1000) / 1000 : 0,
				max: work.length > 0 ? Math.round(work[work.length - 1] * 1000) / 1000 : 0,
			},
			viewport: {
				cssWidth: this.viewport.cssWidth,
				cssHeight: this.viewport.cssHeight,
				dpr: this.viewport.dpr,
			},
		};
	}
}
