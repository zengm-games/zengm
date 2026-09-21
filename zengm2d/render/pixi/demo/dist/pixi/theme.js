/** Palette extraite de l'image de reference (analyse pixel, 2026-09-20). */
export const REF_THEME = {
	/** Parquet : teintes bois dominantes. */
	floorLight: 0xc89868,
	floorMid: 0xb88858,
	floorDark: 0xa87848,
	floorEdge: 0x8a5f38,
	/** Marquage jaune vif (axe central et cercles). */
	lineBright: 0xf8f808,
	lineSoft: 0xe8d818,
	/** Equipes : vert contre bleu (zones laterales de la reference). */
	home: 0x11725e,
	homeDark: 0x0b4a3c,
	away: 0x028aee,
	awayDark: 0x015a9c,
	/** Ballon : orange bois fonce, lisible sur le parquet. */
	ball: 0xd4551e,
	ballEdge: 0x7a2c0a,
	/** Ombres et fond hors terrain. */
	shadow: 0x282828,
	background: 0x080808,
	text: 0xf5f1e8,
	textDark: 0x2e2b26,
}         ;

export const TEAM_LABELS = [
	{ abbrev: "VRT", color: REF_THEME.home, dark: REF_THEME.homeDark, name: "Equipe Verte" },
	{ abbrev: "BLU", color: REF_THEME.away, dark: REF_THEME.awayDark, name: "Equipe Bleue" },
];
