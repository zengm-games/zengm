import type { PlayerStatMax } from "./types.ts";

// Should all the extra ones be in teamStats["derived"]?
export type TeamStatAttr =
	| ("blk" | "evA" | "evG" | "fol" | "fow" | "gL" | "gMin" | "gOTL" | "gT" | "gW" | "ga" | "gp" | "gpGoalie" | "gpSkater" | "gs" | "gv" | "gwA" | "gwG" | "hit" | "min" | "minAvailable" | "oppBlk" | "oppEvA" | "oppEvG" | "oppFol" | "oppFow" | "oppGL" | "oppGMin" | "oppGOTL" | "oppGT" | "oppGW" | "oppGa" | "oppGp" | "oppGpGoalie" | "oppGpSkater" | "oppGs" | "oppGv" | "oppGwA" | "oppGwG" | "oppHit" | "oppMin" | "oppMinAvailable" | "oppPim" | "oppPm" | "oppPpA" | "oppPpG" | "oppPpMin" | "oppPpo" | "oppPts" | "oppS" | "oppShA" | "oppShG" | "oppShMin" | "oppShft" | "oppSv" | "oppTk" | "oppTsa" | "pim" | "pm" | "ppA" | "ppG" | "ppMin" | "ppo" | "pts" | "s" | "shA" | "shG" | "shMin" | "shft" | "sv" | "tk" | "tsa")
	| "g"
	| "a"
	| "sa"
	| "sPct"
	| "svPct"
	| "foPct"
	| "ppPct"
	| "gaa"
	| "oppG"
	| "oppA"
	| "oppAa"
	| "oppSPct"
	| "oppSvPct"
	| "oppFoPct"
	| "oppPpPct"
	| "oppGaa";

type PlayerStatAttrString = "keyStats" | "keyStatsWithGoalieGP" | "gRec";

// Stats row as stored in the database, in p.stats
export type PlayerStats = Record<
	("blk" | "evA" | "evG" | "fol" | "fow" | "gL" | "gMin" | "gOTL" | "gT" | "gW" | "ga" | "gp" | "gpGoalie" | "gpSkater" | "gs" | "gv" | "gwA" | "gwG" | "hit" | "min" | "minAvailable" | "oppBlk" | "oppEvA" | "oppEvG" | "oppFol" | "oppFow" | "oppGL" | "oppGMin" | "oppGOTL" | "oppGT" | "oppGW" | "oppGa" | "oppGp" | "oppGpGoalie" | "oppGpSkater" | "oppGs" | "oppGv" | "oppGwA" | "oppGwG" | "oppHit" | "oppMin" | "oppMinAvailable" | "oppPim" | "oppPm" | "oppPpA" | "oppPpG" | "oppPpMin" | "oppPpo" | "oppPts" | "oppS" | "oppShA" | "oppShG" | "oppShMin" | "oppShft" | "oppSv" | "oppTk" | "oppTsa" | "pim" | "pm" | "ppA" | "ppG" | "ppMin" | "ppo" | "pts" | "s" | "shA" | "shG" | "shMin" | "shft" | "sv" | "tk" | "tsa") | ("dps" | "gc" | "gps" | "oppQs" | "oppRbs" | "oppSo" | "ops" | "so"),
	number | undefined
> &
	Record<("aMax" | "blkMax" | "evAMax" | "evGMax" | "folMax" | "fowMax" | "gMax" | "gaMax" | "gvMax" | "hitMax" | "minMax" | "pimMax" | "pmMax" | "ppAMax" | "ppGMax" | "ppMinMax" | "ptsMax" | "sMax" | "shAMax" | "shGMax" | "shMinMax" | "shftMax" | "svMax" | "tkMax" | "tsaMax"), PlayerStatMax>;

// Numeric stats can be undefined in historical data from before a stat was tracked (even gp and min)
export type PlayerStatsPlus = Record<
	Exclude<
		| ("blk" | "evA" | "evG" | "fol" | "fow" | "gL" | "gMin" | "gOTL" | "gT" | "gW" | "ga" | "gp" | "gpGoalie" | "gpSkater" | "gs" | "gv" | "gwA" | "gwG" | "hit" | "min" | "minAvailable" | "oppBlk" | "oppEvA" | "oppEvG" | "oppFol" | "oppFow" | "oppGL" | "oppGMin" | "oppGOTL" | "oppGT" | "oppGW" | "oppGa" | "oppGp" | "oppGpGoalie" | "oppGpSkater" | "oppGs" | "oppGv" | "oppGwA" | "oppGwG" | "oppHit" | "oppMin" | "oppMinAvailable" | "oppPim" | "oppPm" | "oppPpA" | "oppPpG" | "oppPpMin" | "oppPpo" | "oppPts" | "oppS" | "oppShA" | "oppShG" | "oppShMin" | "oppShft" | "oppSv" | "oppTk" | "oppTsa" | "pim" | "pm" | "ppA" | "ppG" | "ppMin" | "ppo" | "pts" | "s" | "shA" | "shG" | "shMin" | "shft" | "sv" | "tk" | "tsa")
		| ("dps" | "gc" | "gps" | "oppQs" | "oppRbs" | "oppSo" | "ops" | "so")
		| ("a" | "a60" | "age" | "amin" | "evA60" | "evG60" | "evPts60" | "foPct" | "g" | "g60" | "gRec" | "gaa" | "keyStats" | "keyStatsWithGoalieGP" | "ppA60" | "ppG60" | "ppPts60" | "ps" | "pts" | "pts60" | "s60" | "sPct" | "sa" | "shA60" | "shG60" | "shPts60" | "svPct"),
		PlayerStatAttrString
	>,
	number | undefined
> &
	Record<PlayerStatAttrString, string> &
	Record<("aMax" | "blkMax" | "evAMax" | "evGMax" | "folMax" | "fowMax" | "gMax" | "gaMax" | "gvMax" | "hitMax" | "minMax" | "pimMax" | "pmMax" | "ppAMax" | "ppGMax" | "ppMinMax" | "ptsMax" | "sMax" | "shAMax" | "shGMax" | "shMinMax" | "shftMax" | "svMax" | "tkMax" | "tsaMax"), PlayerStatMax>;

export type Position = "C" | "W" | "D" | "G";

export type PlayerRatings = {
	hgt: number;
	stre: number;
	spd: number;
	endu: number;
	pss: number;
	wst: number;
	sst: number;
	stk: number;
	oiq: number;
	chk: number;
	blk: number;
	fcf: number;
	diq: number;
	glk: number;
	fuzz: number;
	injuryIndex?: number;
	locked?: boolean;
	godMode?: true;
	ovr: number;
	pot: number;
	ovrs: Record<Position, number>;
	pots: Record<Position, number>;
	pos: string;
	season: number;
	skills: string[];
};

export type RatingKey =
	| "hgt"
	| "stre"
	| "spd"
	| "endu"
	| "pss"
	| "wst"
	| "sst"
	| "stk"
	| "oiq"
	| "chk"
	| "blk"
	| "fcf"
	| "diq"
	| "glk";
