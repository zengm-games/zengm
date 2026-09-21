/** HUD PixiJS : scoreboard central, chrono, shot clock, possession. */
import { Container, Graphics, Text, TextStyle } from "pixi.js";
import { REF_THEME, TEAM_LABELS } from "./theme.js";

export const formatClock = (seconds        )         => {
	const safe = Math.max(0, seconds);
	const minutes = Math.floor(safe / 60);
	const secs = Math.floor(safe % 60);
	return `${minutes}:${String(secs).padStart(2, "0")}`;
};

export const buildHud = (layer           , width        )                                                                       => {
	const panel = new Graphics();
	const panelWidth = Math.min(560, width - 24);
	const panelHeight = 88;
	panel.roundRect((width - panelWidth) / 2, 14, panelWidth, panelHeight, 6).fill({ color: 0x0b0d10, alpha: 0.86 });
	panel.rect((width - panelWidth) / 2, 14, panelWidth, panelHeight).stroke({ color: REF_THEME.lineBright, width: 1, alpha: 0.35 });
	layer.addChild(panel);

	const blockWidth = 150;
	const leftBlock = new Graphics().rect((width - panelWidth) / 2, 14, blockWidth, panelHeight).fill(TEAM_LABELS[0].color);
	const rightBlock = new Graphics().rect((width + panelWidth) / 2 - blockWidth, 14, blockWidth, panelHeight).fill(TEAM_LABELS[1].color);
	layer.addChild(leftBlock, rightBlock);

	const style = (size        , weight = "700", fill = REF_THEME.text) =>
		new TextStyle({ fontFamily: "system-ui, sans-serif", fontSize: size, fontWeight: weight, fill });

	const homeName = new Text({ text: TEAM_LABELS[0].abbrev, style: style(20) });
	const awayName = new Text({ text: TEAM_LABELS[1].abbrev, style: style(20) });
	const homeScore = new Text({ text: "0", style: style(34) });
	const awayScore = new Text({ text: "0", style: style(34) });
	const clock = new Text({ text: "12:00", style: style(32) });
	const period = new Text({ text: "1E QUART-TEMPS", style: style(12, "600", REF_THEME.lineSoft) });
	const shotClock = new Text({ text: "24", style: style(18) });
	const shotRing = new Graphics();
	const possession = new Graphics();
	layer.addChild(homeName, awayName, homeScore, awayScore, clock, period, shotClock, shotRing, possession);

	homeName.anchor.set(0.5);
	awayName.anchor.set(0.5);
	homeScore.anchor.set(0.5);
	awayScore.anchor.set(0.5);
	clock.anchor.set(0.5);
	period.anchor.set(0.5);
	shotClock.anchor.set(0.5);

	const panelX = (width - panelWidth) / 2;
	homeName.position.set(panelX + blockWidth / 2, 14 + 24);
	homeScore.position.set(panelX + blockWidth / 2, 14 + 58);
	awayName.position.set(panelX + panelWidth - blockWidth / 2, 14 + 24);
	awayScore.position.set(panelX + panelWidth - blockWidth / 2, 14 + 58);
	clock.position.set(width / 2, 14 + 34);
	period.position.set(width / 2, 14 + 66);
	shotClock.position.set(width / 2 + 96, 14 + 40);
	possession.position.set(width / 2 - 96, 14 + 40);

	return {
		update(frame) {
			homeScore.text = String(frame.score[0]);
			awayScore.text = String(frame.score[1]);
			clock.text = formatClock(frame.gameClock);
			period.text = frame.period <= 4 ? `${frame.period}E QUART-TEMPS` : `PROLONGATION ${frame.period - 4}`;
			shotClock.text = String(Math.max(0, Math.ceil(frame.shotClock)));
			shotRing.clear();
			shotRing.circle(shotClock.position.x, shotClock.position.y, 20)
				.fill({ color: frame.shotClock <= 5 ? 0x7a2b2b : 0x151a20, alpha: frame.shotClock <= 5 ? 1 : 0.9 })
				.stroke({ color: frame.shotClock <= 5 ? 0xff6b6b : REF_THEME.lineBright, width: 2, alpha: frame.shotClock <= 5 ? 1 : 0.5 });
			possession.clear();
			if (frame.possession !== null) {
				possession.circle(possession.position.x, possession.position.y, 12).fill(TEAM_LABELS[frame.possession].color);
			}
			// Le label possession suit la couleur d'equipe.
		},
	};
};
