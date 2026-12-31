/** HUD PixiJS : scoreboard central, chrono, shot clock, possession, banniere. */
import { Container, Graphics, Sprite, Text, TextStyle, Texture } from "pixi.js";
import { REF_THEME, TEAM_LABELS } from "./theme.ts";

export const formatClock = (seconds: number): string => {
	const safe = Math.max(0, seconds);
	const minutes = Math.floor(safe / 60);
	const secs = Math.floor(safe % 60);
	return `${minutes}:${String(secs).padStart(2, "0")}`;
};

/** Periodes par defaut (demo, francais). L'app passe ses propres libelles. */
const periodLabelFr = (period: number): string =>
	period <= 4 ? `${period}E QUART-TEMPS` : `PROLONGATION ${period - 4}`;

export type HudTeam = {
	abbrev: string;
	/** Nom complet du club (region + nom), affiche sous le logo. */
	name?: string;
	/** Couleur du bloc (nombre pixi ou chaine CSS). */
	color: number | string;
	logoTexture?: Texture;
};

export type HudOptions = {
	/** Equipes reelles ; defaut = equipes de la demo (TEAM_LABELS). */
	teams?: [HudTeam, HudTeam];
	/** Libelles de periode ; defaut = francais (demo). */
	periodName?: (period: number) => string;
	/** Banniere de commentaire jaune en bas de canvas (app broadcast). */
	commentary?: boolean;
	/**
	 * Position du panneau score : "top" (demo, defaut) ou "bottom" (console
	 * broadcast de l'app, facon SimCast Live). En bas, la banniere de
	 * commentaire passe en haut pour ne pas chevaucher le scoreboard.
	 */
	position?: "top" | "bottom";
};

export const buildHud = (
	layer: Container,
	width: number,
	height: number,
	options: HudOptions = {},
): {
	update: (frame: import("./engine2d.ts").TrajectoryFrame) => void;
	setCommentary: (text: string) => void;
	setSituation: (text: string) => void;
} => {
	const home = options.teams?.[0] ?? TEAM_LABELS[0];
	const away = options.teams?.[1] ?? TEAM_LABELS[1];
	const periodName = options.periodName ?? periodLabelFr;

	const bottom = options.position === "bottom";
	const panel = new Graphics();
	const panelWidth = Math.min(600, width - 24);
	const panelHeight = 104;
	const panelY = bottom ? height - panelHeight - 10 : 14;
	panel
		.roundRect((width - panelWidth) / 2, panelY, panelWidth, panelHeight, 6)
		.fill({ color: 0x0b0d10, alpha: 0.86 });
	panel
		.rect((width - panelWidth) / 2, panelY, panelWidth, panelHeight)
		.stroke({ color: REF_THEME.lineBright, width: 1, alpha: 0.35 });
	layer.addChild(panel);

	const blockWidth = 160;
	const leftBlock = new Graphics()
		.rect((width - panelWidth) / 2, panelY, blockWidth, panelHeight)
		.fill(home.color);
	const rightBlock = new Graphics()
		.rect(
			(width + panelWidth) / 2 - blockWidth,
			panelY,
			blockWidth,
			panelHeight,
		)
		.fill(away.color);
	layer.addChild(leftBlock, rightBlock);

	const style = (
		size: number,
		weight: "600" | "700" | "800" = "700",
		fill: number = REF_THEME.text,
	) =>
		new TextStyle({
			fontFamily: "system-ui, sans-serif",
			fontSize: size,
			fontWeight: weight,
			fill,
		});

	// Logo si texture fournie, sinon abbreviation (degrade gracieux).
	const teamIdentity = (
		team: HudTeam,
		x: number,
		y: number,
	): Text | undefined => {
		if (team.logoTexture) {
			const sprite = new Sprite(team.logoTexture);
			const logoHeight = 30;
			const ratio = logoHeight / Math.max(1, sprite.texture.height);
			sprite.scale.set(ratio);
			sprite.anchor.set(0.5);
			sprite.position.set(x, y);
			layer.addChild(sprite);
			return undefined;
		}
		const text = new Text({ text: team.abbrev, style: style(20) });
		text.anchor.set(0.5);
		text.position.set(x, y);
		layer.addChild(text);
		return text;
	};

	const blockCenter = (side: 0 | 1) =>
		side === 0
			? (width - panelWidth) / 2 + blockWidth / 2
			: (width + panelWidth) / 2 - blockWidth / 2;

	// Nom complet du club : l'habillage broadcast des vrais clubs (le logo seul ne
	// dit pas qui joue a un spectateur occasionnel). Les noms NBA les plus longs
	// (Golden State Warriors, Minnesota Timberwolves) tiennent dans le bloc
	// grace a une police reduite plutot qu'une troncature.
	const MAX_NAME_CHARS = 24;
	const teamNameText = (team: HudTeam, x: number, y: number): void => {
		if (!team.name) {
			return;
		}
		const label =
			team.name.length > MAX_NAME_CHARS
				? `${team.name.slice(0, MAX_NAME_CHARS - 1)}…`
				: team.name;
		const text = new Text({
			text: label.toUpperCase(),
			style: style(label.length > 19 ? 10 : 12, "700", REF_THEME.text),
		});
		text.anchor.set(0.5);
		text.position.set(x, y);
		layer.addChild(text);
	};

	const homeIdentity = teamIdentity(home, blockCenter(0), panelY + 26);
	const awayIdentity = teamIdentity(away, blockCenter(1), panelY + 26);
	teamNameText(home, blockCenter(0), panelY + 48);
	teamNameText(away, blockCenter(1), panelY + 48);
	const homeScore = new Text({ text: "0", style: style(34) });
	const awayScore = new Text({ text: "0", style: style(34) });
	const clock = new Text({ text: "12:00", style: style(32) });
	const period = new Text({
		text: periodName(1),
		style: style(12, "600", REF_THEME.lineSoft),
	});
	const shotClock = new Text({ text: "24", style: style(18) });
	const shotRing = new Graphics();
	const possession = new Graphics();
	layer.addChild(
		homeScore,
		awayScore,
		clock,
		period,
		shotClock,
		shotRing,
		possession,
	);

	homeScore.anchor.set(0.5);
	awayScore.anchor.set(0.5);
	clock.anchor.set(0.5);
	period.anchor.set(0.5);
	shotClock.anchor.set(0.5);

	const panelX = (width - panelWidth) / 2;
	homeScore.position.set(panelX + blockWidth / 2, panelY + 78);
	awayScore.position.set(panelX + panelWidth - blockWidth / 2, panelY + 78);
	clock.position.set(width / 2, panelY + 40);
	period.position.set(width / 2, panelY + 78);
	shotClock.position.set(width / 2 + 104, panelY + 46);
	possession.position.set(width / 2 - 104, panelY + 46);

	// Banniere de commentaire (style broadcast : bandeau jaune bas de canvas).
	const bannerHeight = 30;
	const bannerY = bottom ? 0 : height - bannerHeight;
	const bannerBar = options.commentary
		? new Graphics()
				.rect(0, bannerY, width, bannerHeight)
				.fill(REF_THEME.lineBright)
		: null;
	if (bannerBar) {
		layer.addChild(bannerBar);
	}
	const bannerText = new Text({
		text: "",
		style: style(
			Math.max(14, Math.round(height / 44)),
			"800",
			REF_THEME.textDark,
		),
	});
	bannerText.anchor.set(0.5, 0.5);
	bannerText.position.set(width / 2, bannerY + bannerHeight / 2);
	if (bannerBar) {
		layer.addChild(bannerText);
	}
	// Les identites equipe sont prises en reference au centre des blocs.
	void homeIdentity;
	void awayIdentity;

	// Pastille de situation (lancer-franc, faute, remplacement, temps-mort) :
	// coin haut-gauche, masquee quand le texte est vide.
	const chip = new Graphics();
	const chipText = new Text({
		text: "",
		style: style(15, "800", REF_THEME.text),
	});
	chipText.anchor.set(0.5, 0.5);
	layer.addChild(chip, chipText);
	let chipVisible = false;
	const setSituation = (text: string): void => {
		if (!chipVisible && text === "") {
			return;
		}
		chipText.text = text;
		chip.clear();
		chipVisible = text !== "";
		if (!chipVisible) {
			return;
		}
		const w = Math.max(120, chipText.width + 24);
		const h = 30;
		chip.roundRect(12, 12, w, h, 5).fill({ color: 0x0b0d10, alpha: 0.88 });
		chip
			.rect(12, 12, w, h)
			.stroke({ color: REF_THEME.lineBright, width: 1, alpha: 0.5 });
		chipText.position.set(12 + w / 2, 12 + h / 2);
	};

	return {
		setSituation,
		update(frame) {
			homeScore.text = String(frame.score[0]);
			awayScore.text = String(frame.score[1]);
			clock.text = formatClock(frame.gameClock);
			period.text = periodName(frame.period);
			shotClock.text = String(Math.max(0, Math.ceil(frame.shotClock)));
			shotRing.clear();
			shotRing
				.circle(shotClock.position.x, shotClock.position.y, 20)
				.fill({
					color: frame.shotClock <= 5 ? 0x7a2b2b : 0x151a20,
					alpha: frame.shotClock <= 5 ? 1 : 0.9,
				})
				.stroke({
					color: frame.shotClock <= 5 ? 0xff6b6b : REF_THEME.lineBright,
					width: 2,
					alpha: frame.shotClock <= 5 ? 1 : 0.5,
				});
			possession.clear();
			if (frame.possession !== null) {
				const possessionColor =
					frame.possession === 0 ? home.color : away.color;
				possession.circle(0, 0, 12).fill(possessionColor);
			}
		},
		setCommentary(text: string) {
			bannerText.text = text;
		},
	};
};
