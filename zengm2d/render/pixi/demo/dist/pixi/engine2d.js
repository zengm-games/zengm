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
import { Application, Assets, Container, Graphics, Sprite, Text, Texture, TextStyle } from "pixi.js";
import { REF_THEME, TEAM_LABELS } from "./theme.js";
import { COURT } from "./courtTheme.js";

                               
	             
	                  
	               
	                        
	                          
	                  
	                      
	                                                                                                                          
	                                                                   
  

                               
	                          
	              
	               
	                         
  

const METERS_X = (width        , height        ) => {
	const pad = Math.min(width, height) * 0.06;
	return Math.min((width - pad * 2) / COURT.length, (height - pad * 2) / COURT.width);
};

/** Construction de l'application Pixi : un calque par profondeur visuelle. */
export const createEngine2D = async (options                 ) => {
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

	const scale = METERS_X(options.width, options.height);
	const offsetX = (options.width - COURT.length * scale) / 2;
	const offsetY = (options.height - COURT.width * scale) / 2;
	const toX = (meters        ) => offsetX + meters * scale;
	const toY = (meters        ) => offsetY + meters * scale;

	return { app, world, floorLayer, shadowLayer, playersLayer, ballLayer, hudLayer, scale, offsetX, offsetY, toX, toY };
};

/** Parquet : lattes horizontales alternées + marquage jaune vif (reference). */
export const buildFloor = (layer           , scale        )       => {
	const board = new Graphics();
	const plankCount = 22;
	const plankHeight = (COURT.width * scale) / plankCount;
	for (let i = 0; i < plankCount; i++) {
		// Alternance de trois teintes de bois, comme le parquet de la reference.
		const tone = [REF_THEME.floorLight, REF_THEME.floorMid, REF_THEME.floorDark][i % 3];
		board.rect(0, i * plankHeight, COURT.length * scale, plankHeight).fill(tone);
	}
	// Liseres de lattes (fonce, discret).
	for (let i = 1; i < plankCount; i++) {
		board.rect(0, i * plankHeight - 0.5, COURT.length * scale, 1).fill({ color: REF_THEME.floorEdge, alpha: 0.35 });
	}
	// Fond hors terrain.
	const apron = new Graphics();
	apron.rect(-scale, -scale, (COURT.length + 2) * scale, (COURT.width + 2) * scale).fill(REF_THEME.floorEdge);
	layer.addChildAt(apron, 0);
	layer.addChild(board);

	const lines = new Graphics();
	const lineWidth = Math.max(1.5, scale * 0.06);
	const draw = () => lines;
	void draw;

	// Limites et ligne mediane : jaune vif (marquage dominant de la reference).
	lines.rect(0, 0, COURT.length * scale, COURT.width * scale).stroke({ color: REF_THEME.lineBright, width: lineWidth });
	lines.moveTo(COURT.length * scale / 2, 0).lineTo(COURT.length * scale / 2, COURT.width * scale)
		.stroke({ color: REF_THEME.lineBright, width: lineWidth });

	// Cercle central jaune rempli (zone claire de la reference).
	lines.circle((COURT.length * scale) / 2, (COURT.width * scale) / 2, COURT.centerCircle * scale)
		.fill({ color: REF_THEME.lineSoft, alpha: 0.28 })
		.stroke({ color: REF_THEME.lineBright, width: lineWidth });

	for (const side of [0, 1]         ) {
		const direction = side === 0 ? 1 : -1;
		const baseX = side === 0 ? 0 : COURT.length * scale;
		const hoopX = side === 0 ? COURT.hoopInset * scale : (COURT.length - COURT.hoopInset) * scale;
		// Raquette
		lines.rect(
			side === 0 ? 0 : baseX - COURT.paintDepth * scale,
			(COURT.width * scale - COURT.paintWidth * scale) / 2,
			COURT.paintDepth * scale,
			COURT.paintWidth * scale,
		).stroke({ color: REF_THEME.lineBright, width: lineWidth });
		// Arc a 3 points (portion circulaire + segments droits)
		const radius = COURT.threePointRadius * scale;
		const yMid = (COURT.width * scale) / 2;
		const cornerOffset = Math.sqrt(Math.max(0, radius * radius - (COURT.paintDepth * scale) ** 2 * 0.25));
		const clampY = Math.min(yMid - 0.1, yMid + cornerOffset);
		void clampY;
		const angle = Math.asin(Math.min(1, (COURT.paintWidth * scale / 2) / radius));
		lines.arc(hoopX, yMid, radius, direction > 0 ? Math.PI - angle : -angle, direction > 0 ? Math.PI + angle : angle)
			.stroke({ color: REF_THEME.lineBright, width: lineWidth });
		const straightX = hoopX + Math.cos(direction > 0 ? Math.PI - angle : angle) * radius;
		const straightY = yMid + Math.sin(direction > 0 ? Math.PI - angle : angle) * radius;
		lines.moveTo(side === 0 ? 0 : baseX, straightY - 0).lineTo(straightX, straightY)
			.stroke({ color: REF_THEME.lineBright, width: lineWidth });
		lines.moveTo(side === 0 ? 0 : baseX, 2 * yMid - straightY).lineTo(straightX, 2 * yMid - straightY)
			.stroke({ color: REF_THEME.lineBright, width: lineWidth });
		// Cercle de lancer franc
		lines.circle(hoopX + direction * (COURT.paintDepth - COURT.hoopInset) * scale, yMid, 1.8 * scale)
			.stroke({ color: REF_THEME.lineBright, width: lineWidth });
		// Panier
		lines.circle(hoopX, yMid, 0.23 * scale).stroke({ color: REF_THEME.ballEdge, width: Math.max(2, scale * 0.09) });
		// Panneau
		lines.moveTo(hoopX - direction * 0.35 * scale, yMid - 0.9 * scale)
			.lineTo(hoopX - direction * 0.35 * scale, yMid + 0.9 * scale)
			.stroke({ color: REF_THEME.textDark, width: Math.max(2, scale * 0.1) });
	}
	layer.addChild(lines);
};

/** Joueurs : disque d'equipe + numero. Reutilisable d'une frame a l'autre. */
                             
	                                                                      
  

export const buildPlayers = (
	playersLayer           ,
	shadowLayer           ,
	firstFrame                 ,
	scale        ,
	textures                                     ,
)                => {
	const byPid = new Map();
	const radius = Math.max(7, scale * 0.55);
	for (const player of firstFrame.players) {
		const team = TEAM_LABELS[player.team];
		const shadow = new Graphics().circle(0, radius * 0.45, radius).fill({ color: REF_THEME.shadow, alpha: 0.32 });
		const slotTexture = player.team === 0 ? textures?.home : textures?.away;
		// Si un sprite est fourni pour ce slot, il remplace le disque vectoriel
		// (meme origine, meme echelle : aucune logique a changer).
		const body            = slotTexture
			? (() => {
					const sprite = new Sprite(slotTexture);
					sprite.width = radius * 2.2;
					sprite.height = radius * 2.2;
					sprite.anchor.set(0.5);
					return sprite;
				})()
			: new Graphics()
				.circle(0, 0, radius)
				.fill(team.color)
				.stroke({ color: team.dark, width: Math.max(1.5, scale * 0.07) });
		const label = new Text({
			text: String(player.jersey),
			style: new TextStyle({
				fontFamily: "system-ui, sans-serif",
				fontSize: Math.max(8, radius * 0.95),
				fontWeight: "700",
				fill: REF_THEME.text,
			}),
		});
		label.anchor.set(0.5);
		body.addChild(label);
		playersLayer.addChild(body);
		shadowLayer.addChild(shadow);
		byPid.set(player.pid, { body, label, shadow });
	}
	return { byPid };
};

/** Ballon : disque orange + hauteur projetee (z) et ombre au sol. */
export const buildBall = (
	ballLayer           ,
	shadowLayer           ,
	scale        ,
)                                         => {
	const radius = Math.max(4, scale * 0.22);
	const sprite = new Graphics()
		.circle(0, 0, radius)
		.fill(REF_THEME.ball)
		.stroke({ color: REF_THEME.ballEdge, width: Math.max(1, scale * 0.05) });
	const shadow = new Graphics().circle(0, 0, radius * 1.05).fill({ color: REF_THEME.shadow, alpha: 0.35 });
	ballLayer.addChild(sprite);
	shadowLayer.addChild(shadow);
	return { sprite, shadow };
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
	"player-home": { size: [64, 64], fallback: "cercle couleur d'equipe + numero" },
	/** Disque du joueur equipe 1 (exterieur). */
	"player-away": { size: [64, 64], fallback: "cercle couleur d'equipe + numero" },
	/** Ballon. */
	ball: { size: [32, 32], fallback: "disque orange + couture" },
	/** Tuile de parquet (facultatif : remplace les lattes vectorielles). */
	"court-plank": { size: [256, 128], fallback: "lattes vectorielles 3 teintes" },
	/** Fond hors terrain (facultatif). */
	"court-apron": { size: [512, 512], fallback: "aplat sombre" },
}         ;

                                                       

/**
 * Charge un sprite dans un slot et le renvoie. Si le fichier est absent,
 * retourne null : l'appelant garde son rendu vectoriel (degrade gracieux).
 *
 * Utilisation dans main.ts / tactic-ui.ts :
 *   const tex = await tryLoadSprite("player-home", "./sprites/player-home.png");
 *   if (tex) { const sprite = new Sprite(tex); ... } // sinon : rendu actuel
 */
export const tryLoadSprite = async (
	slot                ,
	url        ,
)                                                                          => {
	try {
		const response = await fetch(url, { method: "HEAD" });
		if (!response.ok) {
			return null;
		}
		// On ne charge pas la texture ici : Assets (pixi.js) le fait dans la
		// couche appelante. Ce hook valide l'existence et documente le slot.
		return { slot, width: SPRITE_SLOTS[slot].size[0], height: SPRITE_SLOTS[slot].size[1] };
	} catch {
		return null;
	}
};
