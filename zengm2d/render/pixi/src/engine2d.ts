/**
 * Moteur 2D PixiJS v8 pour zengm2d.
 *
 * Architecture (calques) :
 *   stage
 *    +- floorLayer    parquet en lattes + marquage jaune (reference image)
 *    +- shadowLayer   ombres portees des joueurs et du ballon
 *    +- playersLayer  10 joueurs (disques equipes + numero de maillot)
 *    +- ballLayer     ballon + hauteur (z) projete
 *    +- hudLayer      scoreboard, chrono, shot clock, possession
 *
 * Le rendu consomme uniquement la trajectoire du moteur headless
 * (`TrajectoryFrame[]`) : il ne lit jamais son etat interne.
 */
import {
	Application,
	Assets,
	Container,
	Graphics,
	Sprite,
	Text,
	Texture,
	TextStyle,
} from "pixi.js";
import { roleVisual, type AvatarPose } from "../../src/avatar.ts";
import type { TrajectoryPlayer } from "../../../engine/src/types.ts";
import { REF_THEME, TEAM_LABELS } from "./theme.ts";
import { COURT } from "./courtTheme.ts";
import {
	BACKBOARD_HALF,
	hoopMarkings,
	RIM_RADIUS,
} from "../../src/courtLines.ts";

export type TrajectoryFrame = {
	tick: number;
	gameClock: number;
	period: number;
	score: [number, number];
	possession: number | null;
	shotClock: number;
	clockFrozen?: boolean;
	// Le type de frame vient du moteur, pas d'une copie locale : c'est exactement
	// comme ça que le champ `stamina` a failli ne jamais parvenir au rendu.
	players: TrajectoryPlayer[];
	ball: { x: number; y: number; z: number; holderId: number | null };
};

export type Engine2DOptions = {
	canvas: HTMLCanvasElement;
	width: number;
	height: number;
	backgroundAlpha?: number;
};

const METERS_X = (width: number, height: number) => {
	const pad = Math.min(width, height) * 0.06;
	return Math.min(
		(width - pad * 2) / COURT.length,
		(height - pad * 2) / COURT.width,
	);
};

/**
 * Transform metre -> pixel, recalcule au resize sans recreer l'application.
 * `topPad` reserve une bande haute pour le panonceau HUD (hud.ts : panneau
 * a y=14, hauteur 104, + marge) : sans elle le haut de la raquette passe SOUS
 * le scoreboard et y masque les joueurs (constate en demo 2026-09-26).
 */
export const HUD_BAND = 126;

export const courtTransform = (width: number, height: number, topPad = 0) => {
	const playable = Math.max(160, height - topPad);
	const scale = METERS_X(width, playable);
	return {
		scale,
		offsetX: (width - COURT.length * scale) / 2,
		offsetY: topPad + (playable - COURT.width * scale) / 2,
	};
};

/** Construction de l'application Pixi : un calque par profondeur visuelle. */
export const createEngine2D = async (options: Engine2DOptions) => {
	const app = new Application();
	await app.init({
		canvas: options.canvas,
		width: options.width,
		height: options.height,
		background: REF_THEME.background,
		backgroundAlpha: options.backgroundAlpha ?? 1,
		antialias: true,
		preference: "webgl",
	});

	const world = new Container();
	const floorLayer = new Container();
	const shadowLayer = new Container();
	const playersLayer = new Container();
	const ballLayer = new Container();
	const hudLayer = new Container();
	world.addChild(floorLayer, shadowLayer, playersLayer, ballLayer, hudLayer);
	app.stage.addChild(world);

	const { scale, offsetX, offsetY } = courtTransform(
		options.width,
		options.height,
	);
	// Le parquet se dessine en repere terrain (0,0 = coin du terrain) : sa couche
	// porte la meme marge de centrage que les conversions des joueurs, sinon
	// lignes et pions divergent des que le canvas n'est pas au ratio du terrain.
	floorLayer.position.set(offsetX, offsetY);

	return {
		app,
		world,
		floorLayer,
		shadowLayer,
		playersLayer,
		ballLayer,
		hudLayer,
		scale,
		offsetX,
		offsetY,
	};
};

/** Parquet : lattes horizontales alternées + marquage jaune vif (reference). */
export const buildFloor = (layer: Container, scale: number): void => {
	const board = new Graphics();
	const plankCount = 22;
	const plankHeight = (COURT.width * scale) / plankCount;
	for (let i = 0; i < plankCount; i++) {
		// Alternance de trois teintes de bois, comme le parquet de la reference.
		const tone = [
			REF_THEME.floorLight,
			REF_THEME.floorMid,
			REF_THEME.floorDark,
		][i % 3];
		board
			.rect(0, i * plankHeight, COURT.length * scale, plankHeight)
			.fill(tone);
	}
	// Liseres de lattes (fonce, discret).
	for (let i = 1; i < plankCount; i++) {
		board
			.rect(0, i * plankHeight - 0.5, COURT.length * scale, 1)
			.fill({ color: REF_THEME.floorEdge, alpha: 0.35 });
	}
	// Fond hors terrain.
	const apron = new Graphics();
	apron
		.rect(-scale, -scale, (COURT.length + 2) * scale, (COURT.width + 2) * scale)
		.fill(REF_THEME.floorEdge);
	layer.addChildAt(apron, 0);
	layer.addChild(board);

	const lines = new Graphics();
	const lineWidth = Math.max(1.5, scale * 0.06);
	const draw = () => lines;
	void draw;

	// Limites et ligne mediane : jaune vif (marquage dominant de la reference).
	lines
		.rect(0, 0, COURT.length * scale, COURT.width * scale)
		.stroke({ color: REF_THEME.lineBright, width: lineWidth });
	lines
		.moveTo((COURT.length * scale) / 2, 0)
		.lineTo((COURT.length * scale) / 2, COURT.width * scale)
		.stroke({ color: REF_THEME.lineBright, width: lineWidth });

	// Cercle central jaune rempli (zone claire de la reference).
	lines
		.circle(
			(COURT.length * scale) / 2,
			(COURT.width * scale) / 2,
			COURT.centerCircle * scale,
		)
		.fill({ color: REF_THEME.lineSoft, alpha: 0.28 })
		.stroke({ color: REF_THEME.lineBright, width: lineWidth });

	for (const side of [0, 1] as const) {
		// Marquage partage (metres monde -> pixels) : arcs a 3 points bombant
		// vers le milieu du terrain, corners a 0,91 m des touches, cercle de
		// lancer-franc a 4,6 m, panneau derriere l'arceau.
		const m = hoopMarkings(side, COURT);
		const px = (meters: number) => meters * scale;
		const cy = px(m.arc.cy);

		for (const corner of m.corners) {
			lines
				.moveTo(px(corner.fromX), px(corner.y))
				.lineTo(px(corner.toX), px(corner.y))
				.stroke({ color: REF_THEME.lineBright, width: lineWidth });
		}
		lines
			.arc(px(m.arc.cx), cy, px(m.arc.radius), m.arc.startAngle, m.arc.endAngle)
			.stroke({ color: REF_THEME.lineBright, width: lineWidth });
		// Raquette
		lines
			.rect(px(m.paint.x), px(m.paint.y), px(m.paint.w), px(m.paint.h))
			.stroke({ color: REF_THEME.lineBright, width: lineWidth });
		// Cercle de lancer franc
		lines
			.circle(px(m.freeThrowX), cy, px(1.8))
			.stroke({ color: REF_THEME.lineBright, width: lineWidth });
		// Panier
		lines
			.circle(px(m.hoopX), cy, px(RIM_RADIUS))
			.stroke({ color: REF_THEME.ballEdge, width: Math.max(2, scale * 0.09) });
		// Panneau
		lines
			.moveTo(px(m.backboardX), cy - px(BACKBOARD_HALF))
			.lineTo(px(m.backboardX), cy + px(BACKBOARD_HALF))
			.stroke({ color: REF_THEME.textDark, width: Math.max(2, scale * 0.1) });
	}
	layer.addChild(lines);
};

/** Couleurs par equipe (l'app passe ses vraies couleurs ; defaut = demo). */
export type PlayerTeamTheme = { color: number | string; dark: number | string };

/** Joueurs : avatars vus de dessus, orientes et animés par la pose. */
export type AvatarParts = {
	/** Place le joueur sur le parquet ; porte le numero, qui reste droit. */
	anchor: Container;
	/** Conteneur oriente selon le cap : torse, tete, appuis dessinent vers +x. */
	turn: Container;
	torso: Graphics;
	head: Graphics;
	footFront: Graphics;
	footBack: Graphics;
	number: Text;
	shadow: Graphics;
	/** Anneau de pression defensive (alpha = `roleVisual.outline`). */
	outline: Graphics;
	/** Halo du poseur d'ecran, visible seulement en `SCREEN`. */
	halo: Graphics;
	/** Trainee de deplacement sans ballon, dans le repere du cap. */
	trail: Graphics;
	/** Sprite riche fourni par l'utilisateur : remplace le vectoriel, ne pivote pas. */
	texture: Sprite | null;
};

export type PlayerSprites = { byPid: Map<number, AvatarParts> };

/** Metres monde -> pixels : la conversion depend de la taille du canvas. */
export type ScreenTransform = {
	toX: (meters: number) => number;
	toY: (meters: number) => number;
	scale: number;
};

/** Rayon de dessin d'un joueur, en pixels. */
export const avatarRadius = (scale: number): number =>
	Math.max(7, scale * 0.55);

/**
 * Construit UN joueur anime : ancre positionnee, conteneur oriente
 * (torse/tete/appuis), numero droit. Construit a l'unite parce que le terrain
 * change de population en cours de match : les cinq de la premiere frame ne sont
 * pas ceux du quatrieme quart-temps.
 */
export const buildAvatar = (
	playersLayer: Container,
	shadowLayer: Container,
	player: TrajectoryPlayer,
	scale: number,
	textures?: { home?: Texture; away?: Texture },
	teams?: [PlayerTeamTheme, PlayerTeamTheme],
): AvatarParts => {
	const team = teams?.[player.team] ?? TEAM_LABELS[player.team];
	const radius = avatarRadius(scale);
	const stroke = Math.max(1.5, scale * 0.05);

	// Ombre portee : ellipsee sous les pieds, allongee dans le sens du deplacement.
	const shadow = new Graphics()
		.ellipse(0, radius * 0.45, radius * 0.95, radius * 0.5)
		.fill({ color: REF_THEME.shadow, alpha: 0.3 });
	shadowLayer.addChild(shadow);

	const anchor = new Container();
	const turn = new Container();
	// Halo d'ecran : un cercle large et doux, pose SOUS le corps — un obstacle
	// etabli se lit comme une zone occupee, pas comme un joueur plus gros.
	const halo = new Graphics()
		.circle(0, 0, radius * 1.45)
		.fill({ color: team.color, alpha: 0.3 })
		.stroke({ color: team.dark, width: stroke * 0.9, alpha: 0.85 });
	halo.visible = false;
	anchor.addChild(halo);
	// Trainee de coupe : trois marques dans le dos du cap, en couleur claire —
	// la couleur d'equipe ne se voyait pas sur le parquet a l'echelle du
	// terrain (verifie sur image, tick 2600). Dans `turn`, donc orientees sans
	// avoir a recalculer un angle au dessin.
	const trail = new Graphics();
	for (let i = 1; i <= 3; i++) {
		trail
			.circle(-radius * (0.8 + i * 0.5), 0, radius * (0.42 - i * 0.08))
			.fill({
				color: REF_THEME.text,
				alpha: 0.62 - i * 0.14,
			});
	}
	trail.visible = false;
	turn.addChild(trail);
	// Les appuis sortent du torse, la tete est legerement
	// decalee vers l'avant du cap — c'est ce qui rend l'orientation lisible.
	const footBack = new Graphics().circle(0, 0, radius * 0.26).fill(team.dark);
	const footFront = new Graphics().circle(0, 0, radius * 0.26).fill(team.dark);
	const torso = new Graphics()
		.ellipse(0, 0, radius * 0.8, radius * 0.6)
		.fill(team.color)
		.stroke({ color: team.dark, width: stroke });
	const head = new Graphics()
		.circle(radius * 0.16, 0, radius * 0.38)
		.fill(REF_THEME.textDark)
		.stroke({ color: team.dark, width: stroke * 0.6 });
	turn.addChild(footBack, footFront, torso, head);
	// Anneau de pression : par-dessus le corps, pour qu'un defenseur qui
	// conteste se lise meme quand son homme est joint.
	const outline = new Graphics()
		.ellipse(0, 0, radius * 0.94, radius * 0.74)
		.stroke({ color: REF_THEME.lineBright, width: stroke * 1.15 });
	outline.alpha = 0;
	turn.addChild(outline);
	anchor.addChild(turn);

	// Sprite riche (optionnel) : il remplace le vectoriel. Dessine droit par
	// son auteur, on le translate mais on ne le fait pas pivoter.
	const slotTexture = player.team === 0 ? textures?.home : textures?.away;
	let texture: Sprite | null = null;
	if (slotTexture) {
		turn.visible = false;
		texture = new Sprite(slotTexture);
		texture.width = radius * 2.2;
		texture.height = radius * 2.2;
		texture.anchor.set(0.5);
		anchor.addChild(texture);
	}

	const number = new Text({
		text: String(player.jersey),
		style: new TextStyle({
			fontFamily: "system-ui, sans-serif",
			fontSize: Math.max(8, radius * 0.78),
			fontWeight: "700",
			fill: REF_THEME.text,
		}),
	});
	number.anchor.set(0.5);
	anchor.addChild(number);
	playersLayer.addChild(anchor);
	return {
		anchor,
		turn,
		torso,
		head,
		footFront,
		footBack,
		number,
		shadow,
		outline,
		halo,
		trail,
		texture,
	};
};

export const buildPlayers = (
	playersLayer: Container,
	shadowLayer: Container,
	firstFrame: TrajectoryFrame,
	scale: number,
	textures?: { home?: Texture; away?: Texture },
	teams?: [PlayerTeamTheme, PlayerTeamTheme],
): PlayerSprites => {
	const byPid = new Map<number, AvatarParts>();
	for (const player of firstFrame.players) {
		byPid.set(
			player.pid,
			buildAvatar(playersLayer, shadowLayer, player, scale, textures, teams),
		);
	}
	return { byPid };
};

/**
 * Aligne le jeu de sprites sur la frame courante : construit a la demande les
 * joueurs qui entrent, masque ceux qui sortent.
 *
 * Sans cela, le terrain reste peuple de les cinq de la premiere frame : des la
 * premiere substitution, les sortants restent peints **figes en pleine foulée**
 * et les entrants ne sont jamais dessines. Les deux voies Pixi (demo et vue live
 * ZenGM) construisaient leurs sprites une seule fois — le harnais ne le voyait
 * jamais parce qu'il ne capturait que les premieres secondes du premier quart-temps.
 */
export const syncAvatars = (
	sprites: PlayerSprites,
	frame: TrajectoryFrame,
	build: (player: TrajectoryPlayer) => AvatarParts,
): number[] => {
	const onCourt: number[] = [];
	for (const player of frame.players) {
		let parts = sprites.byPid.get(player.pid);
		if (!parts) {
			parts = build(player);
			sprites.byPid.set(player.pid, parts);
		}
		parts.anchor.visible = true;
		parts.shadow.visible = true;
		onCourt.push(player.pid);
	}
	for (const [pid, parts] of sprites.byPid) {
		if (!onCourt.includes(pid)) {
			parts.anchor.visible = false;
			parts.shadow.visible = false;
		}
	}
	return onCourt;
};

/**
 * Applique une pose calculee par `AvatarAnimator` : cap, etirement du torse,
 * placement des appuis, ombre, et les marques de role (`roleVisual`) que le moteur
 * publie dans `state`. Ne lit que la pose et l'etat — aucune interaction avec la
 * simulation.
 */
export const updateAvatar = (
	parts: AvatarParts,
	pose: AvatarPose,
	transform: ScreenTransform,
	x: number,
	y: number,
	state?: string,
): void => {
	const role = roleVisual(state);
	const radius = avatarRadius(transform.scale);
	parts.halo.visible = role.halo;
	parts.trail.visible = role.trail > 0;
	parts.trail.alpha = role.trail;
	parts.outline.alpha = role.outline;
	const rise = pose.bob * radius;
	parts.anchor.position.set(transform.toX(x), transform.toY(y));
	parts.shadow.position.set(
		transform.toX(x),
		transform.toY(y) + radius * 0.45 + rise * 0.4,
	);
	if (parts.texture) {
		parts.texture.position.set(0, -rise);
		return;
	}
	parts.turn.rotation = pose.heading;
	// Le torse s'allonge dans l'axe du cap quand le joueur pousse, se tasse quand
	// il freine. La monte du buste ne s'applique qu'au torse : les appuis restent
	// poses au sol, sinon un joueur arrete glisserait.
	const stretch = 1 + 0.12 * pose.duty + 0.1 * pose.lean;
	const squeeze = 1 - 0.06 * pose.duty - 0.05 * Math.max(0, -pose.lean);
	parts.turn.scale.set(stretch, squeeze);
	parts.torso.scale.set(1 + rise / radius, 1 + rise / radius);
	parts.footFront.position.set(pose.footL * radius, -radius * 0.42);
	parts.footBack.position.set(pose.footR * radius, radius * 0.42);
	parts.shadow.rotation = pose.heading;
	parts.shadow.scale.set(1 + 0.22 * pose.duty, 1 - 0.1 * pose.duty);
};

/** Ballon : disque orange + hauteur projetee (z) et ombre au sol. */
export const buildBall = (
	ballLayer: Container,
	shadowLayer: Container,
	scale: number,
): { sprite: Graphics; shadow: Graphics } => {
	const radius = Math.max(4, scale * 0.22);
	const sprite = new Graphics()
		.circle(0, 0, radius)
		.fill(REF_THEME.ball)
		.stroke({ color: REF_THEME.ballEdge, width: Math.max(1, scale * 0.05) });
	const shadow = new Graphics()
		.circle(0, 0, radius * 1.05)
		.fill({ color: REF_THEME.shadow, alpha: 0.35 });
	ballLayer.addChild(sprite);
	shadowLayer.addChild(shadow);
	return { sprite, shadow };
};

/**
 * Dessine le ballon a une position monde. Le porteur la donne calculee (main +
 * dribble) ; en vol c'est la balistique du moteur, inchangee.
 */
export const updateBall = (
	ball: { sprite: Graphics; shadow: Graphics },
	transform: ScreenTransform,
	position: { x: number; y: number; z: number },
): void => {
	const groundY = transform.toY(position.y);
	ball.sprite.position.set(
		transform.toX(position.x),
		groundY - position.z * transform.scale * 0.85,
	);
	ball.shadow.position.set(transform.toX(position.x), groundY);
	// En hauteur : l'ombre se dilue et le ballon grossit legerement (indice de profondeur).
	const lift = Math.min(3, position.z);
	ball.shadow.scale.set(1 + lift * 0.18, 1 + lift * 0.18);
	ball.shadow.alpha = Math.max(0.1, 0.35 - lift * 0.07);
	ball.sprite.scale.set(1 + lift * 0.05, 1 + lift * 0.05);
};

/**
 * Emplacements de sprites nommes (spec : l'utilisateur ajoute ses sprites
 * riches lui-meme, sans toucher au coeur du rendu ni au moteur RL).
 *
 * Chaque slot est un Container positionne a l'identique du rendu vectoriel
 * actuel : remplacer le visuel ne change ni les positions ni la logique.
 *
 * Formats acceptes : PNG, WebP, AVIF (fond transparent recommande).
 * Tailles conseillees : joueur 64x64, ballon 32x32, echelle libre.
 */
export const SPRITE_SLOTS = {
	/** Disque du joueur equipe 0 (domicile). */
	"player-home": {
		size: [64, 64],
		fallback: "cercle couleur d'equipe + numero",
	},
	/** Disque du joueur equipe 1 (exterieur). */
	"player-away": {
		size: [64, 64],
		fallback: "cercle couleur d'equipe + numero",
	},
	/** Ballon. */
	ball: { size: [32, 32], fallback: "disque orange + couture" },
	/** Tuile de parquet (facultatif : remplace les lattes vectorielles). */
	"court-plank": {
		size: [256, 128],
		fallback: "lattes vectorielles 3 teintes",
	},
	/** Fond hors terrain (facultatif). */
	"court-apron": { size: [512, 512], fallback: "aplat sombre" },
} as const;

export type SpriteSlotName = keyof typeof SPRITE_SLOTS;

/**
 * Charge un sprite dans un slot et le renvoie. Si le fichier est absent,
 * retourne null : l'appelant garde son rendu vectoriel (degrade gracieux).
 *
 * Utilisation dans main.ts / tactic-ui.ts :
 *   const tex = await tryLoadSprite("player-home", "./sprites/player-home.png");
 *   if (tex) { const sprite = new Sprite(tex); ... } // sinon : rendu actuel
 */
export const tryLoadSprite = async (
	slot: SpriteSlotName,
	url: string,
): Promise<{ slot: SpriteSlotName; width: number; height: number } | null> => {
	try {
		const response = await fetch(url, { method: "HEAD" });
		if (!response.ok) {
			return null;
		}
		// On ne charge pas la texture ici : Assets (pixi.js) le fait dans la
		// couche appelante. Ce hook valide l'existence et documente le slot.
		return {
			slot,
			width: SPRITE_SLOTS[slot].size[0],
			height: SPRITE_SLOTS[slot].size[1],
		};
	} catch {
		return null;
	}
};
