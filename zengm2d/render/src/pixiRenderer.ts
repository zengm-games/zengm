/**
 * Renderer de match zengm2d pour l'application (basket) — habillage broadcast
 * PixiJS v8 : parquet teinte aux couleurs des equipes reelles, scoreboard avec
 * logos, banniere de commentaire en anglais.
 *
 * Meme contrat que `MatchRenderer` (start/stop/play/pause/toggle/setSpeed/
 * seekTick/restart/resize/destroy + tickCursor) : la vue LiveGame echange les
 * deux renderers sans changer son interface. La source de verite reste le
 * moteur : `LivePlayback` avance a la demande, aucune trajectoire n'est
 * materialisee (spec zengm2d section 10).
 *
 * La vue pixi est injectable (`options.view`) : le cycle de vie est testable
 * headless sans WebGL.
 */
import { Assets, Texture, type Container } from "pixi.js";
import type { MatchEvent } from "../../engine/src/events.ts";
import type { SportConfig } from "../../engine/src/sportConfig.ts";
import type { TrajectoryFrame } from "../../engine/src/types.ts";
import {
	buildAvatar,
	buildBall,
	buildFloor,
	buildPlayers,
	syncAvatars,
	courtTransform,
	HUD_BAND,
	createEngine2D,
	updateAvatar,
	updateBall,
	type PlayerSprites,
	type PlayerTeamTheme,
	type ScreenTransform,
} from "../pixi/src/engine2d.ts";
import { AvatarAnimator, type AvatarPose } from "./avatar.ts";
import { buildHud, formatClock, type HudTeam } from "../pixi/src/hud.ts";
import { buildParquet, deriveParquet } from "../pixi/src/parquet.ts";
import { PlaybackClock } from "./clock.ts";
import type { PlaybackSource } from "./playback.ts";
import {
	commentaryLabel,
	periodLabelEn,
	type PlayerNames,
} from "./commentary.ts";

export type TeamDisplay = {
	abbrev: string;
	/** Nom complet (region + nom) ; reserve au HUD etendu. */
	name?: string;
	/** Couleur primaire (CSS hex) ; parquet + maillots + HUD. */
	color?: string;
	/** Couleur foncee (bord des disques) ; defaut = couleur primaire. */
	dark?: string;
	/** URL du logo (imgURL de l'equipe) ; echec de chargement = degrade. */
	logoUrl?: string;
};

/** Vue pixi minimale : injectable pour les tests headless. */
export type BroadcastView = {
	width: number;
	height: number;
	scale: number;
	toX: (meters: number) => number;
	toY: (meters: number) => number;
	setTransform: (
		width: number,
		height: number,
		scale: number,
		offsetX: number,
		offsetY: number,
	) => void;
	playersLayer: {
		addChild: (...children: any[]) => unknown;
		removeChildren: () => any[];
	};
	shadowLayer: { addChild: (...children: any[]) => unknown };
	ballLayer: {
		addChild: (...children: any[]) => unknown;
		removeChildren: () => any[];
	};
	floorLayer: {
		position: { set: (x: number, y: number) => void };
		addChild: (...children: any[]) => unknown;
		removeChildren: () => any[];
	};
	hudLayer: {
		addChild: (...children: any[]) => unknown;
		removeChildren: () => any[];
	};
	app: {
		renderer: { resize: (width: number, height: number) => void };
		ticker: {
			add: (callback: (ticker: { deltaMS: number }) => void) => void;
			remove: (callback: (ticker: { deltaMS: number }) => void) => void;
			FPS: number;
		};
	};
	hud: {
		update: (frame: TrajectoryFrame) => void;
		setCommentary: (text: string) => void;
		setSituation: (text: string) => void;
	};
	destroy: () => void;
};

export type BroadcastViewOptions = {
	canvas: HTMLCanvasElement;
	width: number;
	height: number;
	teams: { home: TeamDisplay; away: TeamDisplay };
	periodName?: (period: number) => string;
	commentary?: boolean;
};

/** Construit la vue pixi : parquet teinte, HUD parametre, calques vides. */
export const createBroadcastView = async (
	options: BroadcastViewOptions,
): Promise<BroadcastView> => {
	const { canvas, teams } = options;
	const engine = await createEngine2D({
		canvas,
		width: options.width,
		height: options.height,
	});
	const { scale, offsetX, offsetY } = courtTransform(
		options.width,
		options.height,
		HUD_BAND,
	);
	// La couche parquet porte la marge verticale (bande HUD) comme les joueurs.
	engine.floorLayer.position.set(offsetX, offsetY);
	const transform = { scale, offsetX, offsetY };

	const homeColor = teams.home.color;
	const awayColor = teams.away.color;
	if (homeColor && awayColor) {
		buildParquet(
			engine.floorLayer,
			transform.scale,
			deriveParquet(homeColor, awayColor),
		);
	} else {
		buildFloor(engine.floorLayer, transform.scale);
	}

	const loadLogo = async (url?: string): Promise<Texture | undefined> => {
		if (!url) {
			return undefined;
		}
		try {
			return (await Assets.load(url)) as Texture;
		} catch {
			return undefined;
		}
	};
	const [homeTexture, awayTexture] = await Promise.all([
		loadLogo(teams.home.logoUrl),
		loadLogo(teams.away.logoUrl),
	]);

	const hudTeams: [HudTeam, HudTeam] = [
		{
			abbrev: teams.home.abbrev,
			name: teams.home.name,
			color: homeColor ?? "#11725e",
			logoTexture: homeTexture,
		},
		{
			abbrev: teams.away.abbrev,
			name: teams.away.name,
			color: awayColor ?? "#028aee",
			logoTexture: awayTexture,
		},
	];
	const hud = buildHud(engine.hudLayer, options.width, options.height, {
		teams: hudTeams,
		periodName: options.periodName,
		commentary: options.commentary ?? true,
	});

	const view = {
		width: options.width,
		height: options.height,
		scale: transform.scale,
		toX: (meters: number) => transform.offsetX + meters * transform.scale,
		toY: (meters: number) => transform.offsetY + meters * transform.scale,
		setTransform(
			newWidth: number,
			newHeight: number,
			newScale: number,
			newOffsetX: number,
			newOffsetY: number,
		) {
			this.width = newWidth;
			this.height = newHeight;
			transform.scale = newScale;
			transform.offsetX = newOffsetX;
			transform.offsetY = newOffsetY;
		},
		playersLayer: engine.playersLayer,
		shadowLayer: engine.shadowLayer,
		ballLayer: engine.ballLayer,
		floorLayer: engine.floorLayer,
		hudLayer: engine.hudLayer,
		app: engine.app,
		hud,
		destroy() {
			// Le canvas appartient a React : on ne le retire pas du DOM.
			engine.app.destroy(false, { children: true, texture: true });
		},
	};
	return view as BroadcastView;
};

export type PixiMatchRendererOptions = {
	canvas: HTMLCanvasElement;
	source: PlaybackSource;
	cfg: SportConfig;
	speed?: number;
	/**
	 * Rythme mesure du play-by-play (ticks moteur par seconde murale). Fourni
	 * par l'app (LiveGame) : sans lui, le rendu ne peut pas suivre le rythme
	 * reel du play-by-play et reste fige a chaque arret (voir `clock.ts`).
	 */
	pace?: number | null;
	teams: { home: TeamDisplay; away: TeamDisplay };
	playerNames?: PlayerNames;
	periodName?: (period: number) => string;
	commentary?: boolean;
	/** Vue injectable (tests headless) ; defaut = createBroadcastView. */
	view?: BroadcastView;
};

const TICKER_MAX_DELTA_MS = 250;
const SPEED_MIN = 0.25;
const SPEED_MAX = 16;

/** Hauteur du canvas : ratio du terrain + bande haute reservee au scoreboard. */
export const courtCanvasHeight = (width: number): number => {
	// 28.65 x 15.24 m : ratio ~0.532, arrondi pour la lisibilite du HUD.
	// HUD_BAND : le scoreboard ne recouvre plus le haut de la raquette.
	return Math.max(320, Math.round(width * 0.55) + HUD_BAND);
};

export class PixiMatchRenderer {
	private source: PlaybackSource;
	private cfg: SportConfig;
	private speed: number;
	private teams: { home: TeamDisplay; away: TeamDisplay };
	private playerNames: PlayerNames;
	private periodNameFn: (period: number) => string;
	private commentaryEnabled: boolean;
	private canvas: HTMLCanvasElement;
	private view: BroadcastView | null;
	private playing = false;
	private started = false;
	private destroyed = false;
	/** Horloge unique (pace du play-by-play + avance bornee). */
	private clock: PlaybackClock;
	private lastEventSeq = -1;
	/** Tick d'effacement de la pastille de situation (null = persistante). */
	private situationClearTick: number | null = null;
	private lastFrame: TrajectoryFrame | null = null;
	private playersRef: PlayerSprites | null = null;
	private playersBuilt = false;
	private ballRef: ReturnType<typeof buildBall> | null = null;
	private onTicker: ((ticker: { deltaMS: number }) => void) | null = null;
	/** Animation des avatars : memoire du mouvement, purely visuelle. */
	private animator = new AvatarAnimator();
	private poses = new Map<number, AvatarPose>();
	private previousCursorTick = 0;

	private constructor(
		options: PixiMatchRendererOptions,
		view: BroadcastView | null,
		resolvedPeriodName: (period: number) => string,
	) {
		this.source = options.source;
		this.cfg = options.cfg;
		this.speed = options.speed ?? 4;
		this.teams = options.teams;
		this.playerNames = options.playerNames ?? new Map();
		this.periodNameFn = resolvedPeriodName;
		this.commentaryEnabled = options.commentary ?? true;
		this.canvas = options.canvas;
		this.view = view;
		this.clock = new PlaybackClock({
			ticksPerSecond: this.cfg.ticksPerSecond,
			speed: this.speed,
			pace: options.pace ?? null,
		});
	}

	/** Creation asynchrone (init pixi + chargement des logos). */
	static async create(
		options: PixiMatchRendererOptions,
	): Promise<PixiMatchRenderer> {
		const periodName = options.periodName ?? periodLabelEn;
		const view =
			options.view ??
			(await createBroadcastView({
				canvas: options.canvas,
				width: options.canvas.clientWidth || 960,
				height: courtCanvasHeight(options.canvas.clientWidth || 960),
				teams: options.teams,
				periodName,
				commentary: options.commentary,
			}));
		return new PixiMatchRenderer(options, view, periodName);
	}

	// -------------------------------------------------------------- cycle de vie

	start(): void {
		if (this.destroyed || this.started || this.view === null) {
			return;
		}
		this.started = true;
		this.onTicker = (ticker) => {
			this.update(Math.min(TICKER_MAX_DELTA_MS, ticker.deltaMS));
		};
		this.view.app.ticker.add(this.onTicker);
		this.play();
	}

	stop(): void {
		if (this.view !== null && this.onTicker !== null) {
			this.view.app.ticker.remove(this.onTicker);
		}
		this.onTicker = null;
		this.started = false;
		this.playing = false;
	}

	play(): void {
		if (!this.destroyed) {
			this.playing = true;
		}
	}

	pause(): void {
		this.playing = false;
	}

	toggle(): void {
		if (this.playing) {
			this.pause();
		} else {
			this.play();
		}
	}

	/** Le renderer peut etre detruit avant la fin de l'init (demontage React). */
	setView(view: BroadcastView | null): void {
		this.view = view;
	}

	destroy(): void {
		if (this.destroyed) {
			return;
		}
		this.stop();
		this.destroyed = true;
		this.view?.destroy();
		this.view = null;
		this.playersRef = null;
		this.ballRef = null;
	}

	// ----------------------------------------------------------------- controles

	setSpeed(speed: number): void {
		this.speed = Math.max(SPEED_MIN, Math.min(SPEED_MAX, speed));
		this.clock.setSpeed(this.speed);
	}

	/**
	 * Rythme du play-by-play (ticks moteur par seconde murale), mesure par l'app.
	 * `null` retablit la lecture libre calibree sur `speed`.
	 */
	setPace(pace: number | null): void {
		this.clock.setPace(pace);
	}

	/**
	 * Horloge pilotee par le play-by-play : le rendu suit son rythme, avec un
	 * temps d'avance borne (`clock.ts`). Un saut de plus de 20 s de jeu (avance
	 * rapide, rembobinage) repositionne le curseur et resynchronise la banniere.
	 * `null` retablit la lecture libre.
	 */
	setTargetTick(tick: number | null): void {
		if (this.clock.setTargetTick(tick)) {
			this.lastEventSeq = -1;
		}
	}

	/** Etat de synchronisation (diagnostic : logs, tests). */
	getSyncInfo(): {
		tick: number;
		targetTick: number | null;
		pace: number | null;
		leadTicks: number;
		pinnedMs: number;
	} {
		return {
			tick: this.clock.cursor,
			targetTick: this.clock.targetTick,
			pace: this.clock.pace,
			leadTicks:
				this.clock.cursor - (this.clock.targetTick ?? this.clock.cursor),
			pinnedMs: this.clock.pinnedMs,
		};
	}

	seekTick(tick: number): void {
		if (this.destroyed || this.view === null) {
			return;
		}
		const maxTick = Math.max(0, this.source.seekMaxTick);
		this.clock.seek(Math.max(0, Math.min(maxTick, tick)));
		// Un seek n'est pas du temps de jeu ecoule : l'animation repart de la.
		this.animator.reset();
		this.previousCursorTick = this.clock.cursor;
		// Re-synchronisation de la banniere avec le nouveau point du match.
		this.lastEventSeq = -1;
		this.renderFrame();
	}

	restart(): void {
		this.seekTick(0);
		this.play();
	}

	resize(): void {
		if (this.destroyed || this.view === null) {
			return;
		}
		const width = this.canvas.clientWidth || this.view.width;
		const height = courtCanvasHeight(width);
		if (width === this.view.width && height === this.view.height) {
			return;
		}
		this.view.app.renderer.resize(width, height);
		this.rebuildView(width, height);
		this.renderFrame();
	}

	get tickCursor(): number {
		return this.clock.cursor;
	}

	get finished(): boolean {
		return this.source.finished;
	}

	/**
	 * Derniere pose calculee pour un joueur (cap, foulée, dribble). Exposee pour
	 * la verification : l'animation doit pouvoir etre lue sans WebGL.
	 */
	getPose(pid: number): AvatarPose | null {
		return this.poses.get(pid) ?? null;
	}

	/**
	 * Avance d'un pas de temps puis dessine. Public : c'est le point d'entree
	 * du ticker ET l'interface de test headless (vue injectee).
	 */
	update(deltaMs: number): void {
		if (this.destroyed || !this.playing || this.view === null) {
			return;
		}
		const maxTick = this.source.maxTick;
		if (maxTick <= 0) {
			return;
		}
		this.clock.step(deltaMs, maxTick);
		this.renderFrame();
	}

	// ------------------------------------------------------------------- interne

	/** Dessine l'etat courant (avance la source au tick courant). */
	private renderFrame(): void {
		if (this.destroyed || this.view === null) {
			return;
		}
		const tick = Math.ceil(this.tickCursor);
		if (tick > 0 || this.lastFrame === null) {
			this.source.advanceTo(tick);
		}
		const frame = this.source.sampleAt(this.tickCursor) ?? this.lastFrame;
		if (frame === null) {
			return;
		}
		this.lastFrame = frame;

		if (!this.playersBuilt) {
			this.buildPlayers(frame);
		}
		if (this.playersRef === null) {
			return;
		}

		// L'animation se joue en temps de match : a 8x le joueur court plus vite,
		// il ne glisse pas. Un saut (seek, avance rapide) ne teleporte pas la foulée.
		const view = this.view;
		const transform: ScreenTransform = {
			toX: view.toX,
			toY: view.toY,
			scale: view.scale,
		};
		// Le terrain change de population : sans synchro par frame, les sortants
		// restent peints figes en pleine foulee et les entrants jamais dessines.
		const playersRef = this.playersRef;
		syncAvatars(playersRef, frame, (player) =>
			buildAvatar(
				view.playersLayer as unknown as Container,
				view.shadowLayer as unknown as Container,
				player,
				view.scale,
				undefined,
				this.teamThemes(),
			),
		);
		const dtSeconds =
			(this.tickCursor - this.previousCursorTick) / this.cfg.ticksPerSecond;
		this.previousCursorTick = this.tickCursor;
		const onCourt = frame.players.map((player) => player.pid);
		for (const pid of [...this.poses.keys()]) {
			if (!onCourt.includes(pid)) {
				this.poses.delete(pid);
			}
		}
		for (const player of frame.players) {
			const sprite = playersRef.byPid.get(player.pid);
			if (!sprite) {
				continue;
			}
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
				},
				dtSeconds,
			);
			updateAvatar(sprite, pose, transform, player.x, player.y, player.state);
			this.poses.set(player.pid, pose);
		}
		this.animator.prune(frame.players.map((player) => player.pid));
		const handlerBall =
			frame.ball.holderId === null
				? null
				: (this.poses.get(frame.ball.holderId)?.ball ?? null);
		if (this.ballRef) {
			updateBall(this.ballRef, transform, handlerBall ?? frame.ball);
		}
		this.view.hud.update(frame);
		this.syncCommentary(tick);
	}

	private teamThemes(): [PlayerTeamTheme, PlayerTeamTheme] {
		const homeColor = this.teams.home.color ?? "#11725e";
		const awayColor = this.teams.away.color ?? "#028aee";
		return [
			{ color: homeColor, dark: this.teams.home.dark ?? homeColor },
			{ color: awayColor, dark: this.teams.away.dark ?? awayColor },
		];
	}

	private buildPlayers(frame: TrajectoryFrame): void {
		if (this.view === null) {
			return;
		}
		this.playersRef = buildPlayers(
			this.view.playersLayer as unknown as Container,
			this.view.shadowLayer as unknown as Container,
			frame,
			this.view.scale,
			undefined,
			this.teamThemes(),
		);
		this.ballRef = buildBall(
			this.view.ballLayer as unknown as Container,
			this.view.shadowLayer as unknown as Container,
			this.view.scale,
		);
		this.playersBuilt = true;
	}

	private syncCommentary(tick: number): void {
		if (this.view === null) {
			return;
		}
		const events: MatchEvent[] = this.source.eventsUpTo(tick);
		for (const event of events) {
			if (event.seq <= this.lastEventSeq) {
				continue;
			}
			this.lastEventSeq = event.seq;
			if (this.commentaryEnabled) {
				const label = commentaryLabel(event, this.playerNames);
				if (label !== "") {
					this.view.hud.setCommentary(
						`${this.periodNameFn(event.period)}  ${formatClock(event.clock)}  ${label}`,
					);
				}
			}
			this.updateSituation(event, tick);
		}
		// Effacement automatique des situations non persistantes.
		if (this.situationClearTick !== null && tick >= this.situationClearTick) {
			this.view.hud.setSituation("");
			this.situationClearTick = null;
		}
	}

	/** Pastille de situation : ce que le moteur rend visible, en clair. */
	private updateSituation(event: MatchEvent, tick: number): void {
		if (this.view === null) {
			return;
		}
		const data = (event.data ?? {}) as Record<string, unknown>;
		const nameOf = (pid: number | undefined): string =>
			pid === undefined ? "" : (this.playerNames.get(pid) ?? `#${pid}`);
		let text: string | null = null;
		let sticky = false;
		switch (event.type) {
			case "FREE_THROW":
				text = `FREE THROW #${String(data.attempt ?? 1)}${data.made === true ? " — MADE" : " — MISS"}`;
				sticky = true; // remplacee par la tentative suivante ou l'event suivant
				break;
			case "FOUL":
				text = `FOUL (${String(data.kind ?? "")}) on ${nameOf(data.onPlayerId as number | undefined)}`;
				break;
			case "SUBSTITUTION": {
				const inName = nameOf(event.playerId);
				const outName = nameOf(event.targetId);
				text = `SUBSTITUTION  ${inName} ⇄ ${outName}`;
				break;
			}
			case "INJURY":
				text = `${nameOf(event.playerId)} INJURED`;
				break;
			case "TIMEOUT":
				text = `TIMEOUT — ${event.team === 0 ? (this.teams.home.name ?? this.teams.home.abbrev) : (this.teams.away.name ?? this.teams.away.abbrev)}`;
				sticky = true; // leve a l'INBOUND suivant
				break;
			case "PERIOD_START":
			case "OVERTIME_START":
				text = this.periodNameFn(event.period);
				break;
			default:
				break;
		}
		if (text !== null) {
			this.view.hud.setSituation(text);
			this.situationClearTick = sticky
				? null
				: tick + 5 * this.cfg.ticksPerSecond;
		} else if (this.situationClearTick === null) {
			// Evenement sans situation alors qu'une situation persistante est
			// affichee (ex. fin de LF sur un rebond) : on efface.
			this.view.hud.setSituation("");
		}
	}

	/** Recree parquet + HUD + joueurs (resize) sans detruire l'application pixi. */
	private rebuildView(width: number, height: number): void {
		if (this.view === null) {
			return;
		}
		const view = this.view;
		const { scale, offsetX, offsetY } = courtTransform(width, height, HUD_BAND);
		view.setTransform(width, height, scale, offsetX, offsetY);
		view.floorLayer.position.set(offsetX, offsetY);

		for (const child of view.floorLayer.removeChildren()) {
			(child as { destroy?: () => void }).destroy?.();
		}
		if (this.teams.home.color && this.teams.away.color) {
			buildParquet(
				view.floorLayer as unknown as Container,
				scale,
				deriveParquet(this.teams.home.color, this.teams.away.color),
			);
		} else {
			buildFloor(view.floorLayer as unknown as Container, scale);
		}
		for (const child of view.hudLayer.removeChildren()) {
			(child as { destroy?: () => void }).destroy?.();
		}
		const hudTeams: [HudTeam, HudTeam] = [
			{
				abbrev: this.teams.home.abbrev,
				name: this.teams.home.name,
				color: this.teams.home.color ?? "#11725e",
			},
			{
				abbrev: this.teams.away.abbrev,
				name: this.teams.away.name,
				color: this.teams.away.color ?? "#028aee",
			},
		];
		view.hud = buildHud(view.hudLayer as unknown as Container, width, height, {
			teams: hudTeams,
			periodName: this.periodNameFn,
			commentary: this.commentaryEnabled,
		});
		this.playersBuilt = false;
		this.playersRef = null;
		this.ballRef = null;
		this.lastEventSeq = -1;
	}
}
