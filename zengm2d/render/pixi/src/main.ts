/**
 * Demarrage de la demo PixiJS.
 * Charge la trajectoire produite par le moteur headless et anime la scene.
 */
import { Graphics } from "pixi.js";
import { Assets, Container, Texture } from "pixi.js";
import {
	buildAvatar,
	buildBall,
	buildFloor,
	buildPlayers,
	syncAvatars,
	courtTransform,
	createEngine2D,
	HUD_BAND,
	tryLoadSprite,
	updateAvatar,
	updateBall,
	type PlayerSprites,
	type TrajectoryFrame,
} from "./engine2d.ts";
import { ENGINE_VERSION } from "../../../engine/src/simulation.ts";
import { AvatarAnimator, type AvatarPose } from "../../src/avatar.ts";
import { buildHud } from "./hud.ts";
import { RecordedSource } from "./playback.ts";
import { COURT } from "./courtTheme.ts";

/** Ticks moteur par seconde de jeu : sert a convertir le temps de lecture en temps de match. */
const TICKS_PER_SECOND = 60;

const canvas = document.getElementById("court") as HTMLCanvasElement;
const statusEl = document.getElementById("status");
const tickerEl = document.getElementById("fps");

const setStatus = (message: string, warn = false) => {
	if (statusEl) {
		statusEl.textContent = message;
		statusEl.className = warn ? "status warn" : "status";
	}
};

/** Etat reel du conteneur pixi : prouve que la pose est bien appliquee a la scene. */
type SpriteProbe = {
	x: number;
	y: number;
	heading: number;
	stretch: number;
	footFront: number;
	footBack: number;
	shadowRotation: number;
	vector: boolean;
};

/** Trajectoires enregistrees par politique (regenerees au build, voir tools/build-pixi.mjs). */
const TRAJECTORIES: Record<string, string> = {
	heuristic: "./trajectory.json",
	neural: "./trajectory-neural.json",
	"neural-rl": "./trajectory-rl.json",
};

type DemoApi = {
	ready: boolean;
	fps: number;
	tick: number;
	maxTick: number;
	/** Identifiants des joueurs presents sur le terrain a la premiere frame. */
	pids: number[];
	/** Politique de la trajectoire en cours de lecture. */
	policyId: string;
	setSpeed: (speed: number) => void;
	seekFraction: (fraction: number) => void;
	/** Bascule la trajectoire enregistree (selecteur de politique de la demo). */
	setPolicy: (policy: string) => Promise<void>;
	pause: () => void;
	play: () => void;
	error: string | null;
	/** Derniere pose calculee d'un joueur (verification : cap, foulée, dribble). */
	probePose: (pid: number) => AvatarPose | null;
	/** Ce que porte realmente le graphe de scene pour ce joueur. */
	probeSprite: (pid: number) => SpriteProbe | null;
};

const api: DemoApi = {
	ready: false,
	fps: 0,
	tick: 0,
	maxTick: 0,
	pids: [],
	policyId: "heuristic",
	setSpeed: () => {},
	seekFraction: () => {},
	setPolicy: async () => {},
	pause: () => {},
	play: () => {},
	error: null,
	probePose: () => null,
	probeSprite: () => null,
};

type TrajectoryMeta = {
	engineVersion?: string;
	policyId?: string;
	generatedAt?: string;
};

const fetchTrajectory = async (
	url: string,
): Promise<{ frames: TrajectoryFrame[]; meta: TrajectoryMeta | null }> => {
	const response = await fetch(url);
	if (!response.ok) {
		throw new Error(
			`trajectoire indisponible (HTTP ${response.status}) : ${url}`,
		);
	}
	const frames: TrajectoryFrame[] = await response.json();
	// Le garde de version : la trajectoire est un enregistrement fige d'un moteur
	// precis ; un moteur plus recent rejouerait un match different.
	const meta = await fetch(url.replace(/\.json$/, ".meta.json"))
		.then((r) => (r.ok ? (r.json() as Promise<TrajectoryMeta>) : null))
		.catch(() => null);
	return { frames, meta };
};

const start = async () => {
	const initial = await fetchTrajectory(TRAJECTORIES.heuristic);
	const frames = initial.frames;
	const source = new RecordedSource(frames);
	// La trajectoire provient d'un autre moteur : le rejeu visuel reste bon,
	// mais ce n'est plus « le match du moteur courant ». Le message persiste —
	// le message de demarrage ne doit pas l'effacer.
	const versionWarning =
		initial.meta?.engineVersion && initial.meta.engineVersion !== ENGINE_VERSION
			? `Trajectoire enregistree sous moteur ${initial.meta.engineVersion} (courant : ${ENGINE_VERSION}) — lancez tools/build-pixi.mjs pour regenerer.`
			: null;

	const engine = await createEngine2D({
		canvas,
		width: canvas.clientWidth,
		height: canvas.clientHeight,
	});
	// Sprites riches (optionnels) : si les fichiers existent dans ./sprites/,
	// ils remplacent le rendu vectoriel ; sinon degrade gracieux (spec sprites).
	const [texHome, texAway, texBall] = (await Promise.all([
		tryLoadSprite("player-home", "./sprites/player-home.png"),
		tryLoadSprite("player-away", "./sprites/player-away.png"),
		tryLoadSprite("ball", "./sprites/ball.png"),
	]).then(() =>
		Promise.all([
			Assets.load("./sprites/player-home.png").catch(() => null),
			Assets.load("./sprites/player-away.png").catch(() => null),
			Assets.load("./sprites/ball.png").catch(() => null),
		]),
	)) as [Texture | null, Texture | null, Texture | null];

	let tickCursor = 0;
	let speed = 4;
	let playing = true;

	// L'animator ne voit que des secondes de JEU : a 8x la foulée s'accelere avec
	// le match, elle ne depend pas de la fluidite du navigateur.
	const animator = new AvatarAnimator();
	const poses = new Map<number, AvatarPose>();
	let previousCursor = 0;

	/** Affichage courant : unique source de verite des conversions metre -> pixel. */
	const view = {
		scale: engine.scale,
		offsetX: engine.offsetX,
		offsetY: engine.offsetY,
		toX: (meters: number) => view.offsetX + meters * view.scale,
		toY: (meters: number) => view.offsetY + meters * view.scale,
	};
	let players: PlayerSprites;
	let ball: ReturnType<typeof buildBall>;
	let hud: ReturnType<typeof buildHud>;

	// Bordure du terrain (hors-monde) : encadrement sombre, comme la reference.
	const border = new Graphics();
	engine.world.addChildAt(border, 0);

	const empty = (layer: Container) => {
		for (const child of layer.removeChildren()) {
			(child as { destroy?: () => void }).destroy?.();
		}
	};

	/** Recre tout ce dont la geometrie depend de la taille : initialisation et resize. */
	const rebuildScene = (width: number, height: number) => {
		// HUD_BAND : la bande haute est reservee au scoreboard (plus de joueur
		// masque sous le panneau).
		const { scale, offsetX, offsetY } = courtTransform(width, height, HUD_BAND);
		Object.assign(view, { scale, offsetX, offsetY });
		// Le parquet se dessine en repere terrain : sa couche porte la marge de centrage.
		engine.floorLayer.position.set(offsetX, offsetY);
		empty(engine.floorLayer);
		buildFloor(engine.floorLayer, scale);
		empty(engine.playersLayer);
		empty(engine.shadowLayer);
		empty(engine.ballLayer);
		players = buildPlayers(
			engine.playersLayer,
			engine.shadowLayer,
			frames[0],
			scale,
			{
				home: texHome ?? undefined,
				away: texAway ?? undefined,
			},
		);
		ball = buildBall(engine.ballLayer, engine.shadowLayer, scale);
		empty(engine.hudLayer);
		hud = buildHud(engine.hudLayer, width, height);
		border
			.clear()
			.rect(
				offsetX - 3,
				offsetY - 3,
				COURT.length * scale + 6,
				COURT.width * scale + 6,
			)
			.stroke({ color: 0x000000, width: 3 });
	};

	let lastWidth = 0;
	let lastHeight = 0;
	const applySize = (width: number, height: number) => {
		if (
			width < 2 ||
			height < 2 ||
			(width === lastWidth && height === lastHeight)
		) {
			return;
		}
		lastWidth = width;
		lastHeight = height;
		engine.app.renderer.resize(width, height);
		rebuildScene(width, height);
	};
	// Un canvas charge avant la premiere mise en page rend a 0 x 0 : l'observateur
	// emet des qu'une taille existe, et a chaque redimensionnement ensuite.
	rebuildScene(canvas.clientWidth, canvas.clientHeight);
	new ResizeObserver((entries) => {
		const box = entries[0]?.contentRect;
		if (box) {
			applySize(box.width, box.height);
		}
	}).observe(canvas);

	api.setSpeed = (value) => {
		speed = Math.max(0.25, Math.min(16, value));
	};
	api.seekFraction = (fraction) => {
		tickCursor = source.maxTick * Math.max(0, Math.min(1, fraction));
		animator.reset();
		previousCursor = tickCursor;
	};
	api.pause = () => {
		playing = false;
	};
	api.play = () => {
		playing = true;
	};
	api.setPolicy = async (policy: string) => {
		const url = TRAJECTORIES[policy];
		if (!url) {
			return;
		}
		setStatus(`Chargement de la trajectoire (${policy})…`);
		const { frames: nextFrames, meta } = await fetchTrajectory(url);
		source.setFrames(nextFrames);
		tickCursor = 0;
		previousCursor = 0;
		animator.reset();
		poses.clear();
		api.maxTick = source.maxTick;
		api.pids = nextFrames[0]?.players.map((player) => player.pid) ?? [];
		api.policyId = meta?.policyId ?? policy;
		if (meta?.engineVersion && meta.engineVersion !== ENGINE_VERSION) {
			setStatus(
				`Trajectoire « ${api.policyId} » enregistree sous moteur ${meta.engineVersion} (courant : ${ENGINE_VERSION}) — regenerez-la avec tools/build-pixi.mjs.`,
				true,
			);
		} else {
			setStatus(
				`Rejeu « ${api.policyId} » — ${nextFrames.length} frames (moteur ${meta?.engineVersion ?? ENGINE_VERSION})`,
			);
		}
	};
	api.probePose = (pid) => poses.get(pid) ?? null;
	api.probeSprite = (pid) => {
		const sprite = players.byPid.get(pid);
		if (!sprite) {
			return null;
		}
		return {
			x: sprite.anchor.position.x,
			y: sprite.anchor.position.y,
			heading: sprite.turn.rotation,
			stretch: sprite.turn.scale.x,
			footFront: sprite.footFront.position.x,
			footBack: sprite.footBack.position.x,
			shadowRotation: sprite.shadow.rotation,
			// Marques de role appliquees (verifiables sans regarder une image).
			halo: sprite.halo.visible ? 1 : 0,
			trail: sprite.trail.visible
				? Math.round(sprite.trail.alpha * 100) / 100
				: 0,
			outline: Math.round(sprite.outline.alpha * 100) / 100,
			// Un sprite riche remplace le vectoriel : dans ce cas l'orientation
			// n'est pas appliquee, par conception (le dessin de l'auteur reste droit).
			vector: sprite.texture === null,
		};
	};

	engine.app.ticker.maxFPS = 120;
	engine.app.ticker.add((ticker) => {
		const deltaSeconds = Math.min(0.25, ticker.deltaMS / 1000);
		if (playing) {
			tickCursor += deltaSeconds * speed * 60;
			if (tickCursor >= source.maxTick) {
				tickCursor = 0; // boucle la demo
				animator.reset();
				previousCursor = 0;
			}
		}
		const frame = source.sample(tickCursor);
		if (!frame) {
			return;
		}
		const dtSeconds = (tickCursor - previousCursor) / TICKS_PER_SECOND;
		previousCursor = tickCursor;
		// Le terrain change de population en cours de match : les cinq de la
		// premiere frame ne sont pas ceux du quatrieme quart-temps. Sans cette
		// synchro, les sortants restent peints figes en pleine foulee et les
		// entrants ne sont jamais dessines.
		const onCourt = syncAvatars(players, frame, (player) =>
			buildAvatar(engine.playersLayer, engine.shadowLayer, player, view.scale, {
				home: texHome ?? undefined,
				away: texAway ?? undefined,
			}),
		);
		for (const pid of [...poses.keys()]) {
			if (!onCourt.includes(pid)) {
				poses.delete(pid);
			}
		}
		api.pids = onCourt;
		for (const player of frame.players) {
			const sprite = players.byPid.get(player.pid);
			if (!sprite) {
				continue;
			}
			const pose = animator.update(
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
			updateAvatar(sprite, pose, view, player.x, player.y, player.state);
			poses.set(player.pid, pose);
		}
		animator.prune(frame.players.map((player) => player.pid));
		const handlerBall =
			frame.ball.holderId === null
				? null
				: (poses.get(frame.ball.holderId)?.ball ?? null);
		updateBall(ball, view, handlerBall ?? frame.ball);
		hud.update(frame);
		api.fps = Math.round(engine.app.ticker.FPS);
		api.tick = Math.round(tickCursor);
	});

	if (tickerEl) {
		setInterval(() => {
			tickerEl.textContent = `${api.fps} fps — tick ${api.tick}/${source.maxTick}`;
		}, 500);
	}
	api.maxTick = source.maxTick;
	api.pids = frames[0].players.map((player) => player.pid);
	api.ready = true;
	setStatus(
		versionWarning ??
			`Moteur PixiJS demarre — ${frames.length} frames, ${frames[0].players.length} joueurs`,
		versionWarning !== null,
	);
};

start().catch((error) => {
	api.error = String(error?.message ?? error);
	setStatus(`Echec du demarrage : ${api.error}`, true);
});

window.zengm2dPixi = api;

declare global {
	interface Window {
		zengm2dPixi: DemoApi;
	}
}
