/**
 * Renderer de match zengm2d pour l'application (basket) — habillage broadcast
 * PixiJS v8 : parquet officiel NBA 2026-27 de l'equipe a domicile (repli :
 * parquet teinte aux couleurs des equipes), scoreboard avec logos, banniere de
 * commentaire en anglais.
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
	HUD_BAND_BOTTOM,
	avatarRadius,
	courtTransformBroadcast,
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
import {
	buildParquet,
	buildParquetFromTexture,
	deriveParquet,
} from "../pixi/src/parquet.ts";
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
	/** Parquet officiel NBA de l'equipe (texture 2026-27), si connue. */
	courtUrl?: string;
	/** Couleur du pourtour du parquet officiel (apron). */
	courtApron?: string;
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
	/** Texture du parquet officiel (equipe NBA a domicile), reutilisee au resize. */
	courtTexture?: Texture | null;
	/** Couleur d'apron du parquet officiel. */
	courtApron?: string;
	/** Logos equipes, conserves pour les reconstruire au resize. */
	logoTextures?: [Texture | undefined, Texture | undefined];
	destroy: () => void;
};

export type BroadcastViewOptions = {
	canvas: HTMLCanvasElement;
	width: number;
	height: number;
	teams: { home: TeamDisplay; away: TeamDisplay };
	periodName?: (period: number) => string;
	commentary?: boolean;
	/** Panneau score en bas (console broadcast app) ou en haut (demo). */
	hudLayout?: "top" | "bottom";
	/** Pas de HUD dessine dans le canvas (scoreboard DOM de l'app). */
	hideHud?: boolean;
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
	const bottom = options.hudLayout === "bottom";
	const { scale, offsetX, offsetY } = bottom
		? courtTransformBroadcast(
				options.width,
				options.height,
				options.hideHud ? 0 : HUD_BAND_BOTTOM,
			)
		: courtTransform(options.width, options.height, HUD_BAND, 0);
	// La couche parquet porte la marge verticale (bande HUD) comme les joueurs.
	engine.floorLayer.position.set(offsetX, offsetY);
	const transform = { scale, offsetX, offsetY };

	const homeColor = teams.home.color;
	const awayColor = teams.away.color;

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
	const [homeTexture, awayTexture, courtTexture] = await Promise.all([
		loadLogo(teams.home.logoUrl),
		loadLogo(teams.away.logoUrl),
		loadLogo(teams.home.courtUrl),
	]);

	if (courtTexture) {
		buildParquetFromTexture(
			engine.floorLayer,
			transform.scale,
			courtTexture,
			teams.home.courtApron ?? homeColor ?? "#11725e",
		);
	} else if (homeColor && awayColor) {
		buildParquet(
			engine.floorLayer,
			transform.scale,
			deriveParquet(homeColor, awayColor),
			homeTexture,
		);
	} else {
		buildFloor(engine.floorLayer, transform.scale);
	}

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
	const hud = options.hideHud
		? { update() {}, setCommentary() {}, setSituation() {} }
		: buildHud(engine.hudLayer, options.width, options.height, {
				teams: hudTeams,
				periodName: options.periodName,
				commentary: options.commentary ?? true,
				position: options.hudLayout ?? "top",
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
		courtTexture: courtTexture ?? null,
		courtApron: teams.home.courtApron ?? homeColor,
		logoTextures: [homeTexture, awayTexture] as [
			Texture | undefined,
			Texture | undefined,
		],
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
	/** Etiquettes nom + poste sous les jetons (SimCast Live). */
	playerLabels?: Map<number, string>;
	periodName?: (period: number) => string;
	commentary?: boolean;
	/** Panneau score en bas (console broadcast app) ou en haut (demo). */
	hudLayout?: "top" | "bottom";
	/** Pas de HUD dessine dans le canvas (scoreboard DOM de l'app). */
	hideHud?: boolean;
	/** Vue injectable (tests headless) ; defaut = createBroadcastView. */
	view?: BroadcastView;
};

const TICKER_MAX_DELTA_MS = 250;
const SPEED_MIN = 0.25;
const SPEED_MAX = 16;

/** Hauteur du canvas : ratio du terrain + bande haute reservee au scoreboard. */
export const courtCanvasHeight = (
	width: number,
	hudLayout: "top" | "bottom" = "top",
): number => {
	if (hudLayout === "bottom") {
		// Plein cadre broadcast : le court remplit toute la largeur (marge 0,8 %).
		// Le scoreboard vit dans le DOM sous le canvas (aucune bande reservee).
		const margin = Math.max(4, Math.round(width * 0.008));
		const courtHeight = Math.round(((width - margin * 2) * 15.24) / 28.65);
		return courtHeight + margin * 2;
	}
	return Math.max(260, Math.round((width * 9) / 16));
};

export class PixiMatchRenderer {
	private source: PlaybackSource;
	private cfg: SportConfig;
	private speed: number;
	private teams: { home: TeamDisplay; away: TeamDisplay };
	private playerNames: PlayerNames;
	private playerLabels: Map<number, string>;
	private periodNameFn: (period: number) => string;
	private commentaryEnabled: boolean;
	private hudLayout: "top" | "bottom";
	private hideHud: boolean;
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
	/** Ballon visuel lisse (evite le saut main <-> balistique au depart d'une passe/tir). */
	private ballVisual: { x: number; y: number; z: number } | null = null;
	private lastFrameInfo: {
		score: [number, number];
		gameClock: number;
		period: number;
		shotClock: number;
		possession: number | null;
		/** Joueurs presents sur le terrain (pour la rotation/energie de la vue live). */
		players: { pid: number; team: number; jersey: number; stamina: number }[];
	} | null = null;
	/** Dernier pas mural (ms) pour le lissage du ballon. */
	private lastStepMs = 0;
	/** Etat des etiquettes (evite le clignotement autour du seuil de collision). */
	private labelShown = new Map<number, boolean>();
	private onTicker: ((ticker: { deltaMS: number }) => void) | null = null;
	/** Animation des avatars : memoire du mouvement, purely visuelle. */
	private animator = new AvatarAnimator();
	private poses = new Map<number, AvatarPose>();
	private previousCursorTick = 0;
	/** Positions visuelles lissees (metres) : absorbe les sauts moteur/roster. */
	private visualPos = new Map<number, { x: number; y: number }>();
	/** Opacite par joueur (fondu d'entree apres un remplacement). */
	private visualAlpha = new Map<number, number>();
	/** Decalages d'ecartement lisses (metres) : evite les pops de voisins. */
	private separationOffsets = new Map<number, { x: number; y: number }>();
	/** Transition visuelle du ballon sur une relocalisation moteur (fondu). */
	private ballFade: { phase: "out" | "in"; elapsedMs: number } | null = null;
	/** Opacite visuelle du ballon (fondu de relocalisation). */
	private ballAlpha = 1;
	/** Apres un seek/chargement : la premiere frame s'affiche sans lissage. */
	private snapVisual = true;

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
		this.playerLabels = options.playerLabels ?? new Map();
		this.periodNameFn = resolvedPeriodName;
		this.commentaryEnabled = options.commentary ?? true;
		this.hudLayout = options.hudLayout ?? "top";
		this.hideHud = options.hideHud ?? false;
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
				height: courtCanvasHeight(
					options.canvas.clientWidth || 960,
					options.hudLayout ?? "top",
				),
				teams: options.teams,
				periodName,
				commentary: options.commentary,
				hudLayout: options.hudLayout,
				hideHud: options.hideHud,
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
			this.resetVisualState();
			this.lastEventSeq = -1;
		}
	}

	/** Reinitialise tous les etats de lissage apres un seek/saut temporel. */
	private resetVisualState(): void {
		this.animator.reset();
		this.poses.clear();
		this.previousCursorTick = this.clock.cursor;
		this.ballVisual = null;
		this.ballFade = null;
		this.ballAlpha = 1;
		this.visualPos.clear();
		this.visualAlpha.clear();
		this.separationOffsets.clear();
		this.labelShown.clear();
		this.snapVisual = true;
		this.lastStepMs = 0;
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
		this.resetVisualState();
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
		const height = courtCanvasHeight(width, this.hudLayout);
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
	getFrameInfo() {
		return this.lastFrameInfo;
	}

	getPose(pid: number): AvatarPose | null {
		return this.poses.get(pid) ?? null;
	}

	/**
	 * Repart la banniere du dernier evenement <= curseur (apres un resync de
	 * timeline de coaching : la numerotation des evenements a pu changer).
	 */
	resetCommentary(): void {
		this.lastEventSeq = -1;
	}

	/** Positions affichees (metres) — diagnostic et tests de continuite. */
	getVisualPositions(): Map<number, { x: number; y: number }> {
		return new Map(
			[...this.visualPos.entries()].map(([pid, p]) => [pid, { ...p }]),
		);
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
		this.lastStepMs = Math.max(0, deltaMs);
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
		this.lastFrameInfo = {
			score: [frame.score[0], frame.score[1]],
			gameClock: frame.gameClock,
			period: frame.period,
			shotClock: frame.shotClock,
			possession: frame.possession,
			players: frame.players.map((player) => ({
				pid: player.pid,
				team: player.team,
				jersey: player.jersey,
				stamina: player.stamina,
			})),
		};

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
				this.playerLabels.get(player.pid),
			),
		);
		// Au rythme du direct (~4x temps de jeu), animer en secondes de jeu
		// faisait vibrer foulée et dribble (aliasing). Plafonner le pas
		// d'animation garde un mouvement lisible ; la position, elle, reste
		// exacte (interpolee par la source).
		const rawDt =
			(this.tickCursor - this.previousCursorTick) / this.cfg.ticksPerSecond;
		this.previousCursorTick = this.tickCursor;
		// L'animation suit le temps de jeu reellement parcouru (borne large pour
		// absorber un saut residuel) : a 4x, plafonner a 0.033 desynchronisait la
		// foulee et le cap du deplacement affiche.
		const dtSeconds = Math.max(0, Math.min(0.25, rawDt));
		const onCourt = frame.players.map((player) => player.pid);
		const onCourtSet = new Set(onCourt);
		for (const pid of [...this.poses.keys()]) {
			if (!onCourtSet.has(pid)) {
				this.poses.delete(pid);
			}
		}
		const display = this.separateDisplayPositions(frame);
		const courtWidth = Number.isFinite(this.cfg.courtWidth)
			? this.cfg.courtWidth
			: 15;
		const wallStepMs = Math.max(0, this.lastStepMs);
		// Vitesse visuelle maximale : ~7 m/s de jeu x le temps de jeu parcouru,
		// avec une marge. Un saut moteur (LF, remplacement) est ainsi rejoint en
		// quelques images au lieu d'un bond instantane.
		const maxVisualStep = Math.max(
			0.35,
			Math.min(1.2, Math.max(0, rawDt) * 7 * 1.35 + 0.05),
		);
		for (const player of frame.players) {
			const sprite = playersRef.byPid.get(player.pid);
			if (!sprite) {
				continue;
			}
			const targetPos = display.get(player.pid) ?? {
				x: player.x,
				y: player.y,
			};
			let vis = this.visualPos.get(player.pid);
			let alpha = this.visualAlpha.get(player.pid) ?? 1;
			if (!vis || this.snapVisual) {
				vis = { x: targetPos.x, y: targetPos.y };
				this.visualPos.set(player.pid, vis);
				alpha = this.snapVisual ? 1 : 0;
				this.visualAlpha.set(player.pid, alpha);
			} else {
				const dx = targetPos.x - vis.x;
				const dy = targetPos.y - vis.y;
				const dist = Math.hypot(dx, dy);
				if (dist <= maxVisualStep) {
					vis.x = targetPos.x;
					vis.y = targetPos.y;
				} else {
					vis.x += (dx / dist) * maxVisualStep;
					vis.y += (dy / dist) * maxVisualStep;
				}
				if (alpha < 1) {
					alpha = Math.min(1, alpha + wallStepMs / 120);
					this.visualAlpha.set(player.pid, alpha);
				}
			}
			sprite.anchor.alpha = alpha;
			sprite.shadow.alpha = alpha;
			const labelAbove = vis.y > courtWidth - 1.9;
			const pose = this.animator.update(
				player.pid,
				{
					x: vis.x,
					y: vis.y,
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
			updateAvatar(
				sprite,
				pose,
				transform,
				vis.x,
				vis.y,
				player.state,
				labelAbove,
			);
			this.poses.set(player.pid, pose);
		}
		this.animator.prune(onCourt);
		// Sortants : fondu court (120 ms) au lieu d'une disparition nette ;
		// en seek/snap on coupe immediatement.
		const fadeStep = wallStepMs / 120;
		for (const pid of [...this.visualPos.keys()]) {
			if (onCourtSet.has(pid)) {
				continue;
			}
			const sprite = playersRef.byPid.get(pid);
			let alpha = this.visualAlpha.get(pid) ?? 1;
			if (!this.snapVisual && sprite && alpha > fadeStep) {
				alpha -= fadeStep;
				this.visualAlpha.set(pid, alpha);
				sprite.anchor.visible = true;
				sprite.shadow.visible = true;
				sprite.anchor.alpha = alpha;
				sprite.shadow.alpha = alpha;
			} else {
				if (sprite) {
					sprite.anchor.visible = false;
					sprite.shadow.visible = false;
				}
				this.visualPos.delete(pid);
				this.visualAlpha.delete(pid);
				this.separationOffsets.delete(pid);
			}
		}
		this.updateLabels(frame, this.visualPos, transform);
		const handlerBall =
			frame.ball.holderId === null
				? null
				: (this.poses.get(frame.ball.holderId)?.ball ?? null);
		if (this.ballRef) {
			const target = handlerBall ?? frame.ball;
			if (this.snapVisual || !this.ballVisual) {
				this.ballVisual = { x: target.x, y: target.y, z: target.z };
				this.ballFade = null;
				this.ballAlpha = 1;
			} else {
				const dx = target.x - this.ballVisual.x;
				const dy = target.y - this.ballVisual.y;
				const dz = target.z - this.ballVisual.z;
				const horiz = Math.hypot(dx, dy);
				const stepMs = Math.max(0, this.lastStepMs);
				// Teleportation moteur (remise en jeu, fin de lancer franc, change de
				// possession) : fondu sortie/entree au lieu d'un arc qui faisait
				// "voler" le ballon a travers le terrain.
				if (!handlerBall && horiz > 2.0 && stepMs > 0 && !this.ballFade) {
					this.ballFade = { phase: "out", elapsedMs: 0 };
				}
				if (this.ballFade) {
					const fade = this.ballFade;
					fade.elapsedMs += stepMs;
					if (fade.phase === "out") {
						this.ballAlpha = Math.max(0, 1 - fade.elapsedMs / 110);
						if (fade.elapsedMs >= 110) {
							this.ballVisual = {
								x: target.x,
								y: target.y,
								z: target.z,
							};
							this.ballFade = { phase: "in", elapsedMs: 0 };
						}
					} else {
						this.ballVisual = { x: target.x, y: target.y, z: target.z };
						this.ballAlpha = Math.min(1, fade.elapsedMs / 140);
						if (fade.elapsedMs >= 140) {
							this.ballFade = null;
							this.ballAlpha = 1;
						}
					}
				} else if (handlerBall) {
					// Ballon tenu : dribble du poseur (avatar). Le passage
					// main <-> dribble (reception, lacher) est raccorde par un lissage
					// court au lieu d'un saut sec ; ensuite on suit la pose directement
					// pour ne pas ecraser l'amplitude du rebond.
					if (horiz + Math.abs(dz) > 0.35) {
						const k = 1 - Math.exp(-Math.min(150, stepMs) / 45);
						this.ballVisual = {
							x: this.ballVisual.x + dx * k,
							y: this.ballVisual.y + dy * k,
							z: this.ballVisual.z + dz * k,
						};
					} else {
						this.ballVisual = { x: target.x, y: target.y, z: target.z };
					}
				} else {
					const k = 1 - Math.exp(-Math.min(150, stepMs) / 35);
					this.ballVisual = {
						x: this.ballVisual.x + dx * k,
						y: this.ballVisual.y + dy * k,
						z: this.ballVisual.z + dz * k,
					};
				}
			}
			updateBall(this.ballRef, transform, this.ballVisual);
			if (this.ballAlpha < 1) {
				this.ballRef.sprite.alpha = this.ballAlpha;
				this.ballRef.shadow.alpha *= this.ballAlpha;
			} else {
				this.ballRef.sprite.alpha = 1;
			}
		}
		this.snapVisual = false;
		this.view.hud.update(frame);
		this.syncCommentary(tick);
	}

	/**
	 * Ecarte uniquement a l'affichage les jetons qui se chevauchent (rayon
	 * visuel > MIN_BODY_DISTANCE moteur de 0,6 m). Les positions moteur ne
	 * changent pas : ballon, jeu et decisions restent intacts. Deterministe
	 * (3 passes, ordre par pid), borne au terrain.
	 */
	private separateDisplayPositions(
		frame: TrajectoryFrame,
	): Map<number, { x: number; y: number }> {
		const scale = this.view?.scale ?? 30;
		// Le rayon visuel inclut le liseré sombre du jeton (rim) : deux jetons
		// dont les centres sont a 2*avatarRadius se touchent deja au bord.
		const stroke = Math.max(1.5, scale * 0.055);
		const minDist = ((2 * (avatarRadius(scale) + stroke * 0.5)) / scale) * 1.08;
		const raw = new Map<number, { x: number; y: number }>();
		const pos = new Map<number, { x: number; y: number }>();
		for (const p of frame.players) {
			raw.set(p.pid, { x: p.x, y: p.y });
			pos.set(p.pid, { x: p.x, y: p.y });
		}
		const pids = frame.players.map((p) => p.pid).sort((a, b) => a - b);
		for (let pass = 0; pass < 3; pass++) {
			for (let i = 0; i < pids.length; i++) {
				for (let j = i + 1; j < pids.length; j++) {
					const a = pos.get(pids[i])!;
					const b = pos.get(pids[j])!;
					let dx = b.x - a.x;
					let dy = b.y - a.y;
					let d = Math.hypot(dx, dy);
					if (d >= minDist) {
						continue;
					}
					if (d < 1e-6) {
						const angle =
							((pids[i] * 13 + pids[j] * 7) % 360) * (Math.PI / 180);
						dx = Math.cos(angle);
						dy = Math.sin(angle);
						d = 1;
					}
					const push = (minDist - d) / 2;
					const ux = dx / d;
					const uy = dy / d;
					a.x -= ux * push;
					a.y -= uy * push;
					b.x += ux * push;
					b.y += uy * push;
				}
			}
		}
		const maxX = Number.isFinite(this.cfg.courtLength)
			? this.cfg.courtLength
			: 28;
		const maxY = Number.isFinite(this.cfg.courtWidth)
			? this.cfg.courtWidth
			: 15;
		for (const p of pos.values()) {
			p.x = Math.max(0.2, Math.min(maxX - 0.2, p.x));
			p.y = Math.max(0.2, Math.min(maxY - 0.2, p.y));
		}
		// Les decalages d'ecartement sont lisses dans le temps : un joueur qui
		// entre/sort ou deux pions qui se croisent ne deplacenet plus leurs
		// voisins d'un coup. En mode snap (seek), on reprend l'offset exact.
		const k = this.snapVisual
			? 1
			: 1 - Math.exp(-Math.max(0, this.lastStepMs) / 45);
		const result = new Map<number, { x: number; y: number }>();
		for (const p of frame.players) {
			const rawP = raw.get(p.pid)!;
			const solvedP = pos.get(p.pid)!;
			const offset = {
				x: solvedP.x - rawP.x,
				y: solvedP.y - rawP.y,
			};
			const previous = this.separationOffsets.get(p.pid);
			const smooth = previous
				? {
						x: previous.x + (offset.x - previous.x) * k,
						y: previous.y + (offset.y - previous.y) * k,
					}
				: offset;
			this.separationOffsets.set(p.pid, smooth);
			result.set(p.pid, {
				x: Math.max(0.2, Math.min(maxX - 0.2, rawP.x + smooth.x)),
				y: Math.max(0.2, Math.min(maxY - 0.2, rawP.y + smooth.y)),
			});
		}
		for (const pid of [...this.separationOffsets.keys()]) {
			if (!raw.has(pid)) {
				this.separationOffsets.delete(pid);
			}
		}
		return result;
	}

	/**
	 * Etiquettes nom + poste : priorite au porteur puis aux joueurs proches du
	 * ballon ; une etiquette qui chevaucherait une etiquette deja posee est
	 * masquee (avec une petite hysteresis pour eviter le clignotement). Le
	 * texte reste lisible dans les amas sans deplacer les pions.
	 */
	private updateLabels(
		frame: TrajectoryFrame,
		display: Map<number, { x: number; y: number }>,
		transform: ScreenTransform,
	): void {
		const playersRef = this.playersRef;
		if (playersRef === null) {
			return;
		}
		const scale = transform.scale;
		const radius = avatarRadius(scale);
		const courtWidth = Number.isFinite(this.cfg.courtWidth)
			? this.cfg.courtWidth
			: 15;
		const holder = frame.ball.holderId;
		const order = frame.players
			.map((player) => {
				const pos = display.get(player.pid) ?? player;
				const dist = Math.hypot(pos.x - frame.ball.x, pos.y - frame.ball.y);
				return { player, pos, priority: player.pid === holder ? -1 : dist };
			})
			.sort((a, b) => a.priority - b.priority || a.player.pid - b.player.pid);
		const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
		const seen = new Set<number>();
		for (const entry of order) {
			const pid = entry.player.pid;
			const parts = playersRef.byPid.get(pid);
			if (!parts || parts.labelWidth <= 0) {
				continue;
			}
			seen.add(pid);
			const cx = transform.toX(entry.pos.x);
			const tokenY = transform.toY(entry.pos.y);
			const above = entry.pos.y > courtWidth - 1.9;
			const cy =
				tokenY + (above ? -1 : 1) * (radius + 4 + parts.labelHeight / 2);
			const rect = {
				x0: cx - parts.labelWidth / 2,
				y0: cy - parts.labelHeight / 2,
				x1: cx + parts.labelWidth / 2,
				y1: cy + parts.labelHeight / 2,
			};
			const wasShown = this.labelShown.get(pid) ?? false;
			// Pour reapparaitre, l'etiquette doit avoir 1,5 px de marge en plus :
			// une etiquette deja visible ne disparait qu'en cas de vrai recouvrement.
			const pad = wasShown ? 0 : 1.5;
			const blocked = placed.some(
				(r) =>
					rect.x0 < r.x1 + pad &&
					rect.x1 > r.x0 - pad &&
					rect.y0 < r.y1 + pad &&
					rect.y1 > r.y0 - pad,
			);
			const show = !blocked;
			this.labelShown.set(pid, show);
			parts.label.visible = show;
			parts.labelBg.visible = show;
			if (show) {
				placed.push(rect);
			}
		}
		for (const pid of [...this.labelShown.keys()]) {
			if (!seen.has(pid)) {
				this.labelShown.delete(pid);
			}
		}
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
			this.playerLabels,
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
		const nameOf = (pid: number | null | undefined): string =>
			typeof pid !== "number" || !Number.isFinite(pid)
				? ""
				: (this.playerNames.get(pid) ?? `#${pid}`);
		let text: string | null = null;
		let sticky = false;
		switch (event.type) {
			case "FREE_THROW":
				text = `FREE THROW #${String(data.attempt ?? 1)}${data.made === true ? " — MADE" : " — MISS"}`;
				sticky = true; // remplacee par la tentative suivante ou l'event suivant
				break;
			case "FOUL": {
				const kind = String(data.kind ?? "");
				const onName = nameOf(data.onPlayerId as number | null | undefined);
				const fouler = nameOf(event.playerId);
				text = onName
					? `FOUL (${kind}) on ${onName}`
					: fouler
						? `FOUL (${kind}) by ${fouler}`
						: `FOUL (${kind})`;
				break;
			}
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
		const bottom = this.hudLayout === "bottom";
		const { scale, offsetX, offsetY } = bottom
			? courtTransformBroadcast(
					width,
					height,
					this.hideHud ? 0 : HUD_BAND_BOTTOM,
				)
			: courtTransform(width, height, HUD_BAND, 0);
		view.setTransform(width, height, scale, offsetX, offsetY);
		view.floorLayer.position.set(offsetX, offsetY);

		for (const child of view.floorLayer.removeChildren()) {
			(child as { destroy?: () => void }).destroy?.();
		}
		if (view.courtTexture) {
			buildParquetFromTexture(
				view.floorLayer as unknown as Container,
				scale,
				view.courtTexture,
				view.courtApron ?? this.teams.home.color ?? "#11725e",
			);
		} else if (this.teams.home.color && this.teams.away.color) {
			buildParquet(
				view.floorLayer as unknown as Container,
				scale,
				deriveParquet(this.teams.home.color, this.teams.away.color),
				view.logoTextures?.[0],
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
				logoTexture: view.logoTextures?.[0],
			},
			{
				abbrev: this.teams.away.abbrev,
				name: this.teams.away.name,
				color: this.teams.away.color ?? "#028aee",
				logoTexture: view.logoTextures?.[1],
			},
		];
		view.hud = this.hideHud
			? { update() {}, setCommentary() {}, setSituation() {} }
			: buildHud(view.hudLayer as unknown as Container, width, height, {
					teams: hudTeams,
					periodName: this.periodNameFn,
					commentary: this.commentaryEnabled,
					position: this.hudLayout,
				});
		// Les calques joueurs/ombres/ballon doivent aussi etre vides : sinon un
		// resize empile de nouveaux sprites par-dessus les anciens, figes.
		for (const layer of [
			view.playersLayer,
			view.shadowLayer,
			view.ballLayer,
		] as unknown as {
			removeChildren?: () => unknown[];
		}[]) {
			const removed = layer?.removeChildren?.() ?? [];
			for (const child of removed) {
				(child as { destroy?: () => void })?.destroy?.();
			}
		}
		this.poses.clear();
		this.visualPos.clear();
		this.visualAlpha.clear();
		this.separationOffsets.clear();
		this.labelShown.clear();
		this.animator.reset();
		this.ballVisual = null;
		this.ballFade = null;
		this.ballAlpha = 1;
		this.snapVisual = true;
		this.playersBuilt = false;
		this.playersRef = null;
		this.ballRef = null;
		this.lastEventSeq = -1;
	}
}
