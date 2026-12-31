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
/** Bande reservee au scoreboard quand il est place en bas (vue live app). */
export const HUD_BAND_BOTTOM = 120;

/**
 * Cadre broadcast plein cadre : le court occupe TOUTE la largeur (marge de
 * 0,8 % seulement), le panneau score occupe la bande basse dediee. Plus de
 * bandes laterales vides autour du parquet.
 */
export const courtTransformBroadcast = (
	width: number,
	height: number,
	bottomBand = HUD_BAND_BOTTOM,
) => {
	const margin = Math.max(4, Math.round(width * 0.008));
	const scale = (width - margin * 2) / COURT.length;
	const courtHeight = COURT.width * scale;
	const playable = Math.max(160, height - bottomBand);
	return {
		scale,
		offsetX: margin,
		offsetY: Math.max(0, (playable - courtHeight) / 2),
	};
};

export const courtTransform = (
	width: number,
	height: number,
	topPad = 0,
	bottomPad = 0,
) => {
	const playable = Math.max(160, height - topPad - bottomPad);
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

/**
 * Jeton de joueur style SimCast Live : pastille circulaire (couleur equipe,
 * numero de maillot), anneau de role, chevron de cap, etiquette nom + poste.
 * Les anciens champs de membres restent exposes (invisibles) pour le harnais
 * d'audit de l'animation qui lit positions d'appuis et etirement.
 */
export type AvatarParts = {
	/** Place le jeton sur le parquet ; porte aussi l'etiquette (jamais pivotee). */
	anchor: Container;
	/** Conteneur oriente par le cap : chevron et trainee. */
	turn: Container;
	/** Pastille + numero (jamais pivotee). */
	token: Container;
	number: Text;
	/** Etiquette nom + poste sous le jeton (fond sombre pour la lisibilite). */
	label: Text;
	labelBg: Graphics;
	labelWidth: number;
	labelHeight: number;
	shadow: Graphics;
	/** Anneau de pression defensive (alpha = `roleVisual.outline`). */
	outline: Graphics;
	/** Halo du poseur d'ecran, visible seulement en `SCREEN`. */
	halo: Graphics;
	/** Trainee de deplacement sans ballon, dans le repere du cap. */
	trail: Graphics;
	/** Sprite riche fourni par l'utilisateur : remplace le vectoriel, ne pivote pas. */
	texture: Sprite | null;
	/** Appuis virtuels (invisibles) : le harnais d'audit lit leur excursion. */
	footFront: Graphics;
	footBack: Graphics;
};

export type PlayerSprites = { byPid: Map<number, AvatarParts> };

/** Metres monde -> pixels : la conversion depend de la taille du canvas. */
export type ScreenTransform = {
	toX: (meters: number) => number;
	toY: (meters: number) => number;
	scale: number;
};

/**
 * Rayon d'un jeton, en pixels. 0,42 m de rayon (0,84 m de diametre) : lisible a
 * la taille de la vue live (numeros + etiquettes) sans etre plus large que la
 * distance de corps du moteur (0,6 m) — les jetons ne se chevauchent plus en
 * permanence (le renderer les espace d'ailleurs a l'affichage).
 */
export const avatarRadius = (scale: number): number =>
	Math.max(10, scale * 0.46);

/**
 * Construit UN jeton anime : pastille couleur equipe + numero + etiquette
 * nom/poste (style SimCast Live), chevron de cap, marques de role. Construit a
 * l'unite parce que le terrain change de population en cours de match.
 */
export const buildAvatar = (
	playersLayer: Container,
	shadowLayer: Container,
	player: TrajectoryPlayer,
	scale: number,
	textures?: { home?: Texture; away?: Texture },
	teams?: [PlayerTeamTheme, PlayerTeamTheme],
	label?: string,
): AvatarParts => {
	const team = teams?.[player.team] ?? TEAM_LABELS[player.team];
	const radius = avatarRadius(scale);
	const stroke = Math.max(1.5, scale * 0.055);

	// Ombre portee : ellipse sous le jeton, allongee dans le sens du deplacement.
	const shadow = new Graphics()
		.ellipse(0, radius * 0.4, radius * 0.9, radius * 0.42)
		.fill({ color: REF_THEME.shadow, alpha: 0.32 });
	shadowLayer.addChild(shadow);

	const anchor = new Container();
	// Halo d'ecran : disque large et doux derriere le jeton.
	const halo = new Graphics()
		.circle(0, 0, radius * 1.42)
		.fill({ color: team.color, alpha: 0.28 })
		.stroke({ color: team.dark, width: stroke * 0.9, alpha: 0.8 });
	halo.visible = false;
	anchor.addChild(halo);

	// Conteneur oriente : trainee de coupe + chevron de cap (petite fleche en
	// bord de pastille pour lire la direction sans tourner le numero).
	const turn = new Container();
	const trail = new Graphics();
	for (let i = 1; i <= 3; i++) {
		trail
			.circle(-radius * (0.85 + i * 0.42), 0, radius * (0.34 - i * 0.07))
			.fill({
				color: REF_THEME.text,
				alpha: 0.55 - i * 0.12,
			});
	}
	trail.visible = false;
	const pointer = new Graphics()
		.moveTo(radius * 0.94, -radius * 0.24)
		.lineTo(radius * 1.28, 0)
		.lineTo(radius * 0.94, radius * 0.24)
		.closePath()
		.fill({ color: REF_THEME.text });
	turn.addChild(trail, pointer);
	anchor.addChild(turn);

	// Pastille : liseré sombre, disque couleur equipe, anneau clair, numero.
	const token = new Container();
	const rim = new Graphics()
		.circle(0, 0, radius + stroke * 0.5)
		.fill({ color: 0x0b0d10, alpha: 0.9 });
	const disc = new Graphics()
		.circle(0, 0, radius)
		.fill(team.color)
		.stroke({ color: REF_THEME.text, width: stroke * 0.55, alpha: 0.9 });
	token.addChild(rim, disc);

	const number = new Text({
		text: String(player.jersey),
		style: new TextStyle({
			fontFamily: "system-ui, sans-serif",
			fontSize: Math.max(9, Math.round(radius * 0.95)),
			fontWeight: "800",
			fill: REF_THEME.text,
			stroke: { color: 0x0b0d10, width: Math.max(2, radius * 0.16) },
		}),
	});
	number.anchor.set(0.5);
	token.addChild(number);
	anchor.addChild(token);

	// Anneau de pression (conteste / deny / aide) : autour du jeton.
	const outline = new Graphics()
		.circle(0, 0, radius * 1.13)
		.stroke({ color: REF_THEME.lineBright, width: stroke * 1.2 });
	outline.alpha = 0;
	anchor.addChild(outline);

	// Etiquette nom + poste, toujours droite sous le jeton (reference SimCast).
	// Pastille sombre + contour : lisible sur le parquet clair et les maillots.
	const fontSize = Math.max(9, Math.round(radius * 0.64));
	const labelH = Math.max(12, Math.ceil(fontSize * 1.4));
	const labelText = new Text({
		text: label ?? "",
		style: new TextStyle({
			fontFamily: "system-ui, sans-serif",
			fontSize,
			fontWeight: "700",
			fill: REF_THEME.text,
			stroke: { color: 0x0b0d10, width: 2 },
			align: "center",
		}),
	});
	labelText.anchor.set(0.5, 0.5);
	const labelW = label ? Math.ceil(labelText.width) + 8 : 0;
	const hasLabel = label !== undefined && label !== "";
	const labelBg = new Graphics();
	if (hasLabel) {
		labelBg
			.roundRect(-labelW / 2, -labelH / 2, labelW, labelH, 3)
			.fill({ color: 0x0b0d10, alpha: 0.66 });
	}
	labelBg.visible = hasLabel;
	labelText.visible = hasLabel;
	const labelY = radius + 4 + labelH / 2;
	labelBg.position.set(0, labelY);
	labelText.position.set(0, labelY);
	anchor.addChild(labelBg, labelText);

	// Sprite riche (optionnel) : il remplace la pastille.
	const slotTexture = player.team === 0 ? textures?.home : textures?.away;
	let texture: Sprite | null = null;
	if (slotTexture) {
		turn.visible = false;
		token.visible = false;
		outline.visible = false;
		texture = new Sprite(slotTexture);
		texture.width = radius * 2.2;
		texture.height = radius * 2.2;
		texture.anchor.set(0.5);
		anchor.addChild(texture);
	}

	const footFront = new Graphics();
	const footBack = new Graphics();
	playersLayer.addChild(anchor);
	return {
		anchor,
		turn,
		token,
		number,
		label: labelText,
		labelBg,
		labelWidth: labelW,
		labelHeight: labelH,
		shadow,
		outline,
		halo,
		trail,
		texture,
		footFront,
		footBack,
	};
};

export const buildPlayers = (
	playersLayer: Container,
	shadowLayer: Container,
	firstFrame: TrajectoryFrame,
	scale: number,
	textures?: { home?: Texture; away?: Texture },
	teams?: [PlayerTeamTheme, PlayerTeamTheme],
	labels?: Map<number, string>,
): PlayerSprites => {
	const byPid = new Map<number, AvatarParts>();
	for (const player of firstFrame.players) {
		byPid.set(
			player.pid,
			buildAvatar(
				playersLayer,
				shadowLayer,
				player,
				scale,
				textures,
				teams,
				labels?.get(player.pid),
			),
		);
	}
	return { byPid };
};

/**
 * Aligne le jeu de sprites sur la frame courante : construit a la demande les
 * joueurs qui entrent, masque ceux qui sortent.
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
 * Applique une pose calculee par `AvatarAnimator` : position du jeton (deja
 * ecartee des autres au besoin), chevron de cap, petite montee au saut, ombre,
 * et marques de role (`roleVisual`). Aucune interaction avec la simulation.
 */
export const updateAvatar = (
	parts: AvatarParts,
	pose: AvatarPose,
	transform: ScreenTransform,
	x: number,
	y: number,
	state?: string,
	labelAbove = false,
): void => {
	const role = roleVisual(state);
	const radius = avatarRadius(transform.scale);
	parts.halo.visible = role.halo;
	parts.trail.visible = role.trail > 0;
	parts.trail.alpha = role.trail;
	parts.outline.alpha = role.outline;
	const rise = (pose.bob + pose.jump * 0.7) * radius;
	parts.anchor.position.set(transform.toX(x), transform.toY(y));
	parts.shadow.position.set(
		transform.toX(x),
		transform.toY(y) + radius * 0.38 + rise * 0.35,
	);
	// Appuis virtuels (invisibles) : le harnais d'audit lit leur excursion.
	parts.footFront.position.set(pose.footL * radius, -radius * 0.42);
	parts.footBack.position.set(pose.footR * radius, radius * 0.42);
	// Etiquette sous le jeton, basculee au-dessus pres de la ligne de touche
	// basse pour ne pas passer sous la banniere de commentaire.
	const labelY = (labelAbove ? -1 : 1) * (radius + 4 + parts.labelHeight / 2);
	parts.label.position.set(0, labelY);
	parts.labelBg.position.set(0, labelY);
	if (parts.texture) {
		parts.texture.position.set(0, -rise);
		return;
	}
	// Le chevron (et la trainee) suivent le cap ; le jeton et l'etiquette
	// restent droits, comme sur la reference SimCast Live.
	parts.turn.rotation = pose.heading;
	parts.turn.scale.set(1 + 0.05 * pose.duty, 1);
	// Saut : le jeton monte pour de bon (au lieu de grossir) ; la legere mise a
	// l'echelle evoque le buste qui s'eleve sans lire comme un zoom.
	const lift = 1 + 0.07 * pose.jump;
	parts.token.position.set(0, -rise * 0.42);
	parts.token.scale.set(lift, lift);
	parts.shadow.rotation = pose.heading;
	parts.shadow.scale.set(
		(1 + 0.16 * pose.duty) * (1 - 0.15 * pose.jump),
		(1 - 0.08 * pose.duty) * (1 - 0.15 * pose.jump),
	);
};

/** Ballon : disque orange + hauteur projetee (z) et ombre au sol. */
export const buildBall = (
	ballLayer: Container,
	shadowLayer: Container,
	scale: number,
): { sprite: Graphics; shadow: Graphics } => {
	const radius = Math.max(4, scale * 0.18);
	const sprite = new Graphics()
		.circle(0, 0, radius)
		.fill(REF_THEME.ball)
		.stroke({ color: REF_THEME.ballEdge, width: Math.max(1.2, scale * 0.06) });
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
