import type { RealTeamInfo } from "./types.ts";

/**
 * Equipes NBA 2026-27 : noms officiels, couleurs, logos et parquet de
 * domicile (source parquets : basketballjerseyarchive.com/nba-courts-2026-27,
 * rendus officiels Locker Vision / NBA ; logos : cdn.nba.com).
 *
 * `key` est le tricode NBA officiel, `srID` l'identifiant de franchise utilise
 * par les donnees de joueurs reelles (ex. BRK pour Brooklyn, GSW pour Golden
 * State, PHO pour Phoenix).
 */
export type NbaTeamInfo = {
	key: string;
	srID: string;
	abbrev: string;
	region: string;
	name: string;
	colors: [string, string, string];
	courtUrl: string;
	/** Couleur du pourtour du terrain (prelevee sur la bordure officielle). */
	courtApron: string;
	logoUrl: string;
};

export const NBA_TEAMS: NbaTeamInfo[] = [
	{
		key: "ATL",
		srID: "ATL",
		abbrev: "ATL",
		region: "Atlanta",
		name: "Hawks",
		colors: ["#e03a3e", "#c1d32f", "#26282a"],
		courtUrl: "/img/courts/atl.webp",
		courtApron: "#0a071a",
		logoUrl: "/img/nba-logos/ATL.svg",
	},
	{
		key: "BOS",
		srID: "BOS",
		abbrev: "BOS",
		region: "Boston",
		name: "Celtics",
		colors: ["#007a33", "#ba9653", "#000000"],
		courtUrl: "/img/courts/bos.webp",
		courtApron: "#00583f",
		logoUrl: "/img/nba-logos/BOS.svg",
	},
	{
		key: "BKN",
		srID: "BRK",
		abbrev: "BKN",
		region: "Brooklyn",
		name: "Nets",
		colors: ["#000000", "#ffffff", "#a0a0a4"],
		courtUrl: "/img/courts/bkn.webp",
		courtApron: "#110416",
		logoUrl: "/img/nba-logos/BKN.svg",
	},
	{
		key: "CHA",
		srID: "CHO",
		abbrev: "CHA",
		region: "Charlotte",
		name: "Hornets",
		colors: ["#00788c", "#1d1160", "#a1a1a4"],
		courtUrl: "/img/courts/cha.webp",
		courtApron: "#026783",
		logoUrl: "/img/nba-logos/CHA.svg",
	},
	{
		key: "CHI",
		srID: "CHI",
		abbrev: "CHI",
		region: "Chicago",
		name: "Bulls",
		colors: ["#ce1141", "#000000", "#ffffff"],
		courtUrl: "/img/courts/chi.webp",
		courtApron: "#00000c",
		logoUrl: "/img/nba-logos/CHI.svg",
	},
	{
		key: "CLE",
		srID: "CLE",
		abbrev: "CLE",
		region: "Cleveland",
		name: "Cavaliers",
		colors: ["#860038", "#041e42", "#fdbb30"],
		courtUrl: "/img/courts/cle.webp",
		courtApron: "#712040",
		logoUrl: "/img/nba-logos/CLE.svg",
	},
	{
		key: "DAL",
		srID: "DAL",
		abbrev: "DAL",
		region: "Dallas",
		name: "Mavericks",
		colors: ["#00538c", "#002b5e", "#b8a99a"],
		courtUrl: "/img/courts/dal.webp",
		courtApron: "#03163e",
		logoUrl: "/img/nba-logos/DAL.svg",
	},
	{
		key: "DEN",
		srID: "DEN",
		abbrev: "DEN",
		region: "Denver",
		name: "Nuggets",
		colors: ["#0e2240", "#fec524", "#8b2131"],
		courtUrl: "/img/courts/den.webp",
		courtApron: "#cca878",
		logoUrl: "/img/nba-logos/DEN.svg",
	},
	{
		key: "DET",
		srID: "DET",
		abbrev: "DET",
		region: "Detroit",
		name: "Pistons",
		colors: ["#c8102e", "#1d42ba", "#bec0c2"],
		courtUrl: "/img/courts/det.webp",
		courtApron: "#042a75",
		logoUrl: "/img/nba-logos/DET.svg",
	},
	{
		key: "GSW",
		srID: "GSW",
		abbrev: "GSW",
		region: "Golden State",
		name: "Warriors",
		colors: ["#1d428a", "#ffc72c", "#262626"],
		courtUrl: "/img/courts/gsw.webp",
		courtApron: "#ffc001",
		logoUrl: "/img/nba-logos/GSW.svg",
	},
	{
		key: "HOU",
		srID: "HOU",
		abbrev: "HOU",
		region: "Houston",
		name: "Rockets",
		colors: ["#ce1141", "#000000", "#c4ced4"],
		courtUrl: "/img/courts/hou.webp",
		courtApron: "#c50628",
		logoUrl: "/img/nba-logos/HOU.svg",
	},
	{
		key: "IND",
		srID: "IND",
		abbrev: "IND",
		region: "Indiana",
		name: "Pacers",
		colors: ["#002d62", "#fdbb30", "#bec0c2"],
		courtUrl: "/img/courts/ind.webp",
		courtApron: "#04163e",
		logoUrl: "/img/nba-logos/IND.svg",
	},
	{
		key: "LAC",
		srID: "LAC",
		abbrev: "LAC",
		region: "Los Angeles",
		name: "Clippers",
		colors: ["#12173f", "#c8102e", "#4891ce"],
		courtUrl: "/img/courts/lac.webp",
		courtApron: "#04163e",
		logoUrl: "/img/nba-logos/LAC.svg",
	},
	{
		key: "LAL",
		srID: "LAL",
		abbrev: "LAL",
		region: "Los Angeles",
		name: "Lakers",
		colors: ["#552583", "#fdb927", "#000000"],
		courtUrl: "/img/courts/lal.webp",
		courtApron: "#fec52d",
		logoUrl: "/img/nba-logos/LAL.svg",
	},
	{
		key: "MEM",
		srID: "MEM",
		abbrev: "MEM",
		region: "Memphis",
		name: "Grizzlies",
		colors: ["#5d76a9", "#12173f", "#f5b112"],
		courtUrl: "/img/courts/mem.webp",
		courtApron: "#e5b888",
		logoUrl: "/img/nba-logos/MEM.svg",
	},
	{
		key: "MIA",
		srID: "MIA",
		abbrev: "MIA",
		region: "Miami",
		name: "Heat",
		colors: ["#98002e", "#f9a01b", "#000000"],
		courtUrl: "/img/courts/mia.webp",
		courtApron: "#000000",
		logoUrl: "/img/nba-logos/MIA.svg",
	},
	{
		key: "MIL",
		srID: "MIL",
		abbrev: "MIL",
		region: "Milwaukee",
		name: "Bucks",
		colors: ["#00471b", "#eee1c6", "#0077c0"],
		courtUrl: "/img/courts/mil.webp",
		courtApron: "#274a32",
		logoUrl: "/img/nba-logos/MIL.svg",
	},
	{
		key: "MIN",
		srID: "MIN",
		abbrev: "MIN",
		region: "Minnesota",
		name: "Timberwolves",
		colors: ["#0c2340", "#236192", "#78be20"],
		courtUrl: "/img/courts/min.webp",
		courtApron: "#042a75",
		logoUrl: "/img/nba-logos/MIN.svg",
	},
	{
		key: "NOP",
		srID: "NOP",
		abbrev: "NOP",
		region: "New Orleans",
		name: "Pelicans",
		colors: ["#0c2340", "#c8102e", "#85714d"],
		courtUrl: "/img/courts/nop.webp",
		courtApron: "#082441",
		logoUrl: "/img/nba-logos/NOP.svg",
	},
	{
		key: "NYK",
		srID: "NYK",
		abbrev: "NYK",
		region: "New York",
		name: "Knicks",
		colors: ["#006bb6", "#f58426", "#bec0c2"],
		courtUrl: "/img/courts/nyk.webp",
		courtApron: "#042a75",
		logoUrl: "/img/nba-logos/NYK.svg",
	},
	{
		key: "OKC",
		srID: "OKC",
		abbrev: "OKC",
		region: "Oklahoma City",
		name: "Thunder",
		colors: ["#007ac1", "#ef3b24", "#002d62"],
		courtUrl: "/img/courts/okc.webp",
		courtApron: "#025fa4",
		logoUrl: "/img/nba-logos/OKC.svg",
	},
	{
		key: "ORL",
		srID: "ORL",
		abbrev: "ORL",
		region: "Orlando",
		name: "Magic",
		colors: ["#0050b5", "#000000", "#c4ced4"],
		courtUrl: "/img/courts/orl.webp",
		courtApron: "#193e8c",
		logoUrl: "/img/nba-logos/ORL.svg",
	},
	{
		key: "PHI",
		srID: "PHI",
		abbrev: "PHI",
		region: "Philadelphia",
		name: "76ers",
		colors: ["#006bb6", "#ed174c", "#002b5c"],
		courtUrl: "/img/courts/phi.webp",
		courtApron: "#042a75",
		logoUrl: "/img/nba-logos/PHI.svg",
	},
	{
		key: "PHX",
		srID: "PHO",
		abbrev: "PHX",
		region: "Phoenix",
		name: "Suns",
		colors: ["#1d1160", "#e56020", "#000000"],
		courtUrl: "/img/courts/phx.webp",
		courtApron: "#110416",
		logoUrl: "/img/nba-logos/PHX.svg",
	},
	{
		key: "POR",
		srID: "POR",
		abbrev: "POR",
		region: "Portland",
		name: "Trail Blazers",
		colors: ["#e03a3e", "#000000", "#ffffff"],
		courtUrl: "/img/courts/por.webp",
		courtApron: "#b20927",
		logoUrl: "/img/nba-logos/POR.svg",
	},
	{
		key: "SAC",
		srID: "SAC",
		abbrev: "SAC",
		region: "Sacramento",
		name: "Kings",
		colors: ["#5a2d81", "#63727a", "#000000"],
		courtUrl: "/img/courts/sac.webp",
		courtApron: "#231f20",
		logoUrl: "/img/nba-logos/SAC.svg",
	},
	{
		key: "SAS",
		srID: "SAS",
		abbrev: "SAS",
		region: "San Antonio",
		name: "Spurs",
		// Le premier couleur sert de fond de scoreboard : noir (lisible) avant
		// l'argent officiel.
		colors: ["#000000", "#c4ced4", "#ffffff"],
		courtUrl: "/img/courts/sas.webp",
		courtApron: "#110416",
		logoUrl: "/img/nba-logos/SAS.svg",
	},
	{
		key: "TOR",
		srID: "TOR",
		abbrev: "TOR",
		region: "Toronto",
		name: "Raptors",
		colors: ["#ce1141", "#000000", "#a1a1a4"],
		courtUrl: "/img/courts/tor.webp",
		courtApron: "#c50628",
		logoUrl: "/img/nba-logos/TOR.svg",
	},
	{
		key: "UTA",
		srID: "UTA",
		abbrev: "UTA",
		region: "Utah",
		name: "Jazz",
		colors: ["#4e008e", "#000000", "#79a3dc"],
		courtUrl: "/img/courts/uta.webp",
		courtApron: "#2a035e",
		logoUrl: "/img/nba-logos/UTA.svg",
	},
	{
		key: "WAS",
		srID: "WAS",
		abbrev: "WAS",
		region: "Washington",
		name: "Wizards",
		colors: ["#002b5c", "#e31837", "#c4ced4"],
		courtUrl: "/img/courts/was.webp",
		courtApron: "#04163e",
		logoUrl: "/img/nba-logos/WAS.svg",
	},
];

const normalize = (value?: string | null) =>
	value
		?.toLowerCase()
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.trim();

/** Equipe NBA correspondant a un club du jeu (region + nom exacts). */
export const getNbaTeam = (
	team:
		| { region?: string | null; name?: string | null; abbrev?: string | null }
		| null
		| undefined,
): NbaTeamInfo | undefined => {
	if (!team) {
		return undefined;
	}

	const name = normalize(team.name);
	const region = normalize(team.region);
	if (name && region) {
		const match = NBA_TEAMS.find(
			(t) => normalize(t.name) === name && normalize(t.region) === region,
		);
		if (match) {
			return match;
		}
	}

	// Ligues fictives / renommees : l'abbreviation (DET, ORL, LAL...) puis la
	// ville unique suffisent a retrouver le parquet officiel 2026-27.
	const abbrev = normalize(team.abbrev);
	if (abbrev) {
		const byAbbrev = NBA_TEAMS.find(
			(t) => normalize(t.abbrev) === abbrev || normalize(t.srID) === abbrev,
		);
		if (byAbbrev) {
			return byAbbrev;
		}
	}
	if (region) {
		const byRegion = NBA_TEAMS.filter((t) => normalize(t.region) === region);
		if (byRegion.length === 1) {
			return byRegion[0];
		}
	}
	return undefined;
};

export const getNbaTeamBySrID = (srID?: string | null) =>
	srID ? NBA_TEAMS.find((t) => t.srID === srID) : undefined;

/**
 * Saison BBGM correspondant a la saison NBA 2026-27 : dans BBGM le numero de
 * saison est l'annee de fin (2027 = 2026-27).
 */
export const NBA_REAL_TEAM_INFO_SEASON = 2027;

const realTeamInfoForSeason = (t: NbaTeamInfo) => ({
	abbrev: t.abbrev,
	region: t.region,
	name: t.name,
	colors: t.colors,
	imgURL: t.logoUrl,
	imgURLSmall: t.logoUrl,
});

/**
 * Noms, couleurs et logos NBA 2026-27 appliques par defaut aux ligues
 * "Real Players" (sans ecraser un eventuel realTeamInfo fourni par
 * l'utilisateur). Les saisons anterieures gardent leurs noms d'origine.
 */
export const defaultRealTeamInfo: RealTeamInfo = Object.fromEntries(
	NBA_TEAMS.map((t) => {
		const seasons: Record<
			number,
			ReturnType<typeof realTeamInfoForSeason>
		> = {};
		// A partir de la saison 2026-27 : chaque nouvelle saison re-applique les
		// memes valeurs (aucun changement = aucun evenement de renommage). Copie
		// par saison pour qu'une equipe ne partage pas ses tableaux avec le jeu
		// de donnees par defaut.
		for (let season = NBA_REAL_TEAM_INFO_SEASON; season <= 2100; season++) {
			seasons[season] = {
				...realTeamInfoForSeason(t),
				colors: [...t.colors] as [string, string, string],
			};
		}
		return [t.srID, { seasons }];
	}),
);
