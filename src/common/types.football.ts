
// Should all the extra ones be in teamStats["derived"]?
export type TeamStatAttr =
	| ("defFmbFrc" | "defFmbLng" | "defFmbRec" | "defFmbTD" | "defFmbYds" | "defInt" | "defIntLng" | "defIntTD" | "defIntYds" | "defPssDef" | "defSft" | "defSk" | "defTckAst" | "defTckLoss" | "defTckSolo" | "drives" | "fg0" | "fg20" | "fg30" | "fg40" | "fg50" | "fgLng" | "fga0" | "fga20" | "fga30" | "fga40" | "fga50" | "fmb" | "fmbLost" | "gp" | "gs" | "ko" | "koTB" | "koYds" | "kr" | "krLng" | "krTD" | "krYds" | "min" | "ok" | "okRec" | "oppDefFmbFrc" | "oppDefFmbLng" | "oppDefFmbRec" | "oppDefFmbTD" | "oppDefFmbYds" | "oppDefInt" | "oppDefIntLng" | "oppDefIntTD" | "oppDefIntYds" | "oppDefPssDef" | "oppDefSft" | "oppDefSk" | "oppDefTckAst" | "oppDefTckLoss" | "oppDefTckSolo" | "oppDrives" | "oppFg0" | "oppFg20" | "oppFg30" | "oppFg40" | "oppFg50" | "oppFgLng" | "oppFga0" | "oppFga20" | "oppFga30" | "oppFga40" | "oppFga50" | "oppFmb" | "oppFmbLost" | "oppGp" | "oppGs" | "oppKo" | "oppKoTB" | "oppKoYds" | "oppKr" | "oppKrLng" | "oppKrTD" | "oppKrYds" | "oppMin" | "oppOk" | "oppOkRec" | "oppPba" | "oppPbw" | "oppPen" | "oppPenYds" | "oppPnt" | "oppPntBlk" | "oppPntIn20" | "oppPntLng" | "oppPntTB" | "oppPntYds" | "oppPr" | "oppPrLng" | "oppPrTD" | "oppPrYds" | "oppPss" | "oppPssCmp" | "oppPssInt" | "oppPssLng" | "oppPssSk" | "oppPssSkYds" | "oppPssTD" | "oppPssYds" | "oppPts" | "oppRba" | "oppRbw" | "oppRec" | "oppRecLng" | "oppRecTD" | "oppRecYds" | "oppRus" | "oppRusLng" | "oppRusTD" | "oppRusYds" | "oppSkAlw" | "oppTgt" | "oppTimePos" | "oppTotStartYds" | "oppTp" | "oppTpa" | "oppXp" | "oppXpa" | "pba" | "pbw" | "pen" | "penYds" | "pnt" | "pntBlk" | "pntIn20" | "pntLng" | "pntTB" | "pntYds" | "pr" | "prLng" | "prTD" | "prYds" | "pss" | "pssCmp" | "pssInt" | "pssLng" | "pssSk" | "pssSkYds" | "pssTD" | "pssYds" | "pts" | "rba" | "rbw" | "rec" | "recLng" | "recTD" | "recYds" | "rus" | "rusLng" | "rusTD" | "rusYds" | "skAlw" | "tgt" | "timePos" | "totStartYds" | "tp" | "tpa" | "xp" | "xpa")
	| "mov"
	| "oppMov"
	| "ptsPerGame"
	| "oppPtsPerGame"
	| "pssYdsPerGame"
	| "rusYdsPerGame"
	| "yds"
	| "ydsPerPlay"
	| "tov"
	| "pssNetYdsPerAtt"
	| "rusYdsPerAtt"
	| "ply"
	| "drivesScoringPct"
	| "drivesTurnoverPct"
	| "avgFieldPosition"
	| "timePerDrive"
	| "playsPerDrive"
	| "ydsPerDrive"
	| "ptsPerDrive"
	| "cmpPct"
	| "qbRat"
	| "pssTDPct"
	| "pssIntPct"
	| "pssYdsPerAtt"
	| "pssAdjYdsPerAtt"
	| "pssYdsPerCmp"
	| "pssAdjNetYdsPerAtt"
	| "pssSkPct"
	| "rusPerGame"
	| "defTck"
	| "fgPct"
	| "xpPct"
	| "kickingPts"
	| "pntYdsPerAtt"
	| "prYdsPerAtt"
	| "krYdsPerAtt"
	| "allPurposeYds"
	| "allTD"
	| "koTBPct"
	| "koYdsPerAtt"
	| "okRecPct"
	| "recYdsPerRec"
	| "recPerGame"
	| "recYdsPerGame"
	| "recCatchPct"
	| "touches"
	| "ydsPerTouch"
	| "ydsFromScrimmage"
	| "rusRecTD"
	| "pbwr"
	| "rbwr"
	| "skAlwPct"
	| "pntTBPct"
	| "pntIn20Pct"
	| "oppYds"
	| "oppYdsPerPlay"
	| "oppTov"
	| "oppPssNetYdsPerAtt"
	| "oppRusYdsPerAtt"
	| "oppPly"
	| "oppDrivesScoringPct"
	| "oppDrivesTurnoverPct"
	| "oppAvgFieldPosition"
	| "oppTimePerDrive"
	| "oppPlaysPerDrive"
	| "oppYdsPerDrive"
	| "oppPtsPerDrive"
	| "oppPssTDPct"
	| "oppPssIntPct"
	| "oppPssYdsPerAtt"
	| "oppPssAdjYdsPerAtt"
	| "oppPssYdsPerCmp"
	| "oppPssAdjNetYdsPerAtt"
	| "oppPssSkPct"
	| "oppPssYdsPerGame"
	| "oppRusPerGame"
	| "oppRusYdsPerGame"
	| "oppDefTck"
	| "oppFg"
	| "oppFga"
	| "oppFgPct"
	| "oppXpPct"
	| "oppKickingPts"
	| "oppPntYdsPerAtt"
	| "oppPrYdsPerAtt"
	| "oppKrYdsPerAtt"
	| "oppAllPurposeYds"
	| "oppAllTD"
	| "oppQbRat"
	| "oppCmpPct"
	| "oppKoTBPct"
	| "oppKoYdsPerAtt"
	| "oppOkRecPct"
	| "oppRecYdsPerRec"
	| "oppRecPerGame"
	| "oppRecYdsPerGame"
	| "oppRecCatchPct"
	| "oppTouches"
	| "oppYdsPerTouch"
	| "oppYdsFromScrimmage"
	| "oppRusRecTD"
	| "oppPbwr"
	| "oppRbwr"
	| "oppSkAlwPct"
	| "oppPntTBPct"
	| "oppPntIn20Pct";

type PlayerStatAttrString = "keyStats" | "qbRec";

// Stats row as stored in the database, in p.stats
export type PlayerStats = Record<
	("defFmbFrc" | "defFmbLng" | "defFmbRec" | "defFmbTD" | "defFmbYds" | "defInt" | "defIntLng" | "defIntTD" | "defIntYds" | "defPssDef" | "defSft" | "defSk" | "defTckAst" | "defTckLoss" | "defTckSolo" | "drives" | "fg0" | "fg20" | "fg30" | "fg40" | "fg50" | "fgLng" | "fga0" | "fga20" | "fga30" | "fga40" | "fga50" | "fmb" | "fmbLost" | "gp" | "gs" | "ko" | "koTB" | "koYds" | "kr" | "krLng" | "krTD" | "krYds" | "min" | "ok" | "okRec" | "oppDefFmbFrc" | "oppDefFmbLng" | "oppDefFmbRec" | "oppDefFmbTD" | "oppDefFmbYds" | "oppDefInt" | "oppDefIntLng" | "oppDefIntTD" | "oppDefIntYds" | "oppDefPssDef" | "oppDefSft" | "oppDefSk" | "oppDefTckAst" | "oppDefTckLoss" | "oppDefTckSolo" | "oppDrives" | "oppFg0" | "oppFg20" | "oppFg30" | "oppFg40" | "oppFg50" | "oppFgLng" | "oppFga0" | "oppFga20" | "oppFga30" | "oppFga40" | "oppFga50" | "oppFmb" | "oppFmbLost" | "oppGp" | "oppGs" | "oppKo" | "oppKoTB" | "oppKoYds" | "oppKr" | "oppKrLng" | "oppKrTD" | "oppKrYds" | "oppMin" | "oppOk" | "oppOkRec" | "oppPba" | "oppPbw" | "oppPen" | "oppPenYds" | "oppPnt" | "oppPntBlk" | "oppPntIn20" | "oppPntLng" | "oppPntTB" | "oppPntYds" | "oppPr" | "oppPrLng" | "oppPrTD" | "oppPrYds" | "oppPss" | "oppPssCmp" | "oppPssInt" | "oppPssLng" | "oppPssSk" | "oppPssSkYds" | "oppPssTD" | "oppPssYds" | "oppPts" | "oppRba" | "oppRbw" | "oppRec" | "oppRecLng" | "oppRecTD" | "oppRecYds" | "oppRus" | "oppRusLng" | "oppRusTD" | "oppRusYds" | "oppSkAlw" | "oppTgt" | "oppTimePos" | "oppTotStartYds" | "oppTp" | "oppTpa" | "oppXp" | "oppXpa" | "pba" | "pbw" | "pen" | "penYds" | "pnt" | "pntBlk" | "pntIn20" | "pntLng" | "pntTB" | "pntYds" | "pr" | "prLng" | "prTD" | "prYds" | "pss" | "pssCmp" | "pssInt" | "pssLng" | "pssSk" | "pssSkYds" | "pssTD" | "pssYds" | "pts" | "rba" | "rbw" | "rec" | "recLng" | "recTD" | "recYds" | "rus" | "rusLng" | "rusTD" | "rusYds" | "skAlw" | "tgt" | "timePos" | "totStartYds" | "tp" | "tpa" | "xp" | "xpa") | ("av" | "qbL" | "qbOTL" | "qbT" | "qbW"),
	number | undefined
>;

// Numeric stats can be undefined in historical data from before a stat was tracked (even gp and min)
export type PlayerStatsPlus = Record<
	Exclude<
		| ("defFmbFrc" | "defFmbLng" | "defFmbRec" | "defFmbTD" | "defFmbYds" | "defInt" | "defIntLng" | "defIntTD" | "defIntYds" | "defPssDef" | "defSft" | "defSk" | "defTckAst" | "defTckLoss" | "defTckSolo" | "drives" | "fg0" | "fg20" | "fg30" | "fg40" | "fg50" | "fgLng" | "fga0" | "fga20" | "fga30" | "fga40" | "fga50" | "fmb" | "fmbLost" | "gp" | "gs" | "ko" | "koTB" | "koYds" | "kr" | "krLng" | "krTD" | "krYds" | "min" | "ok" | "okRec" | "oppDefFmbFrc" | "oppDefFmbLng" | "oppDefFmbRec" | "oppDefFmbTD" | "oppDefFmbYds" | "oppDefInt" | "oppDefIntLng" | "oppDefIntTD" | "oppDefIntYds" | "oppDefPssDef" | "oppDefSft" | "oppDefSk" | "oppDefTckAst" | "oppDefTckLoss" | "oppDefTckSolo" | "oppDrives" | "oppFg0" | "oppFg20" | "oppFg30" | "oppFg40" | "oppFg50" | "oppFgLng" | "oppFga0" | "oppFga20" | "oppFga30" | "oppFga40" | "oppFga50" | "oppFmb" | "oppFmbLost" | "oppGp" | "oppGs" | "oppKo" | "oppKoTB" | "oppKoYds" | "oppKr" | "oppKrLng" | "oppKrTD" | "oppKrYds" | "oppMin" | "oppOk" | "oppOkRec" | "oppPba" | "oppPbw" | "oppPen" | "oppPenYds" | "oppPnt" | "oppPntBlk" | "oppPntIn20" | "oppPntLng" | "oppPntTB" | "oppPntYds" | "oppPr" | "oppPrLng" | "oppPrTD" | "oppPrYds" | "oppPss" | "oppPssCmp" | "oppPssInt" | "oppPssLng" | "oppPssSk" | "oppPssSkYds" | "oppPssTD" | "oppPssYds" | "oppPts" | "oppRba" | "oppRbw" | "oppRec" | "oppRecLng" | "oppRecTD" | "oppRecYds" | "oppRus" | "oppRusLng" | "oppRusTD" | "oppRusYds" | "oppSkAlw" | "oppTgt" | "oppTimePos" | "oppTotStartYds" | "oppTp" | "oppTpa" | "oppXp" | "oppXpa" | "pba" | "pbw" | "pen" | "penYds" | "pnt" | "pntBlk" | "pntIn20" | "pntLng" | "pntTB" | "pntYds" | "pr" | "prLng" | "prTD" | "prYds" | "pss" | "pssCmp" | "pssInt" | "pssLng" | "pssSk" | "pssSkYds" | "pssTD" | "pssYds" | "pts" | "rba" | "rbw" | "rec" | "recLng" | "recTD" | "recYds" | "rus" | "rusLng" | "rusTD" | "rusYds" | "skAlw" | "tgt" | "timePos" | "totStartYds" | "tp" | "tpa" | "xp" | "xpa")
		| ("av" | "qbL" | "qbOTL" | "qbT" | "qbW")
		| ("age" | "allPurposeYds" | "cmpPct" | "defTck" | "fg" | "fgPct" | "fga" | "fp" | "keyStats" | "kickingPts" | "koTBPct" | "koYdsPerAtt" | "krYdsPerAtt" | "okRecPct" | "pbwr" | "pntIn20Pct" | "pntTBPct" | "pntYdsPerAtt" | "prYdsPerAtt" | "pssAdjNetYdsPerAtt" | "pssAdjYdsPerAtt" | "pssIntPct" | "pssNetYdsPerAtt" | "pssSkPct" | "pssTDPct" | "pssYdsPerAtt" | "pssYdsPerCmp" | "pssYdsPerGame" | "qbRat" | "qbRec" | "rbwr" | "recCatchPct" | "recPerGame" | "recYdsPerGame" | "recYdsPerRec" | "rusPerGame" | "rusRecTD" | "rusYdsPerAtt" | "rusYdsPerGame" | "skAlwPct" | "totTD" | "touches" | "xpPct" | "ydsFromScrimmage" | "ydsPerTouch"),
		PlayerStatAttrString
	>,
	number | undefined
> &
	Record<PlayerStatAttrString, string>;

export type PrimaryPosition =
	| "QB"
	| "RB"
	| "WR"
	| "TE"
	| "OL"
	| "DL"
	| "LB"
	| "CB"
	| "S"
	| "K"
	| "P";

export type Position =
	| "QB"
	| "RB"
	| "WR"
	| "TE"
	| "OL"
	| "DL"
	| "LB"
	| "CB"
	| "S"
	| "K"
	| "P"
	| "KR"
	| "PR";

export type PlayerRatings = {
	hgt: number;
	stre: number;
	spd: number;
	endu: number;
	thv: number;
	thp: number;
	tha: number;
	bsc: number;
	elu: number;
	rtr: number;
	hnd: number;
	rbk: number;
	pbk: number;
	pcv: number;
	tck: number;
	prs: number;
	rns: number;
	kpw: number;
	kac: number;
	ppw: number;
	pac: number;
	fuzz: number;
	ovr: number;
	pot: number;
	ovrs: Record<Position, number>;
	pots: Record<Position, number>;
	pos: string;
	season: number;
	skills: string[];
	injuryIndex?: number;
	locked?: boolean;
	godMode?: true;
};

export type RatingKey =
	| "hgt"
	| "stre"
	| "spd"
	| "endu"
	| "thv"
	| "thp"
	| "tha"
	| "bsc"
	| "elu"
	| "rtr"
	| "hnd"
	| "rbk"
	| "pbk"
	| "pcv"
	| "tck"
	| "prs"
	| "rns"
	| "kpw"
	| "kac"
	| "ppw"
	| "pac";
