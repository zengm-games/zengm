import type { PlayerStatMax } from "./types.ts";

// Should all the extra ones be in teamStats["derived"]?
export type TeamStatAttr =
	| ("2b" | "2bPit" | "3b" | "3bPit" | "bb" | "bbPit" | "bf" | "bk" | "bs" | "cg" | "cs" | "csF" | "er" | "gdp" | "gf" | "gp" | "gpPit" | "gs" | "gsPit" | "h" | "hPit" | "hbp" | "hbpPit" | "hld" | "hr" | "hrPit" | "ibb" | "ibbPit" | "l" | "min" | "opp2b" | "opp2bPit" | "opp3b" | "opp3bPit" | "oppBb" | "oppBbPit" | "oppBf" | "oppBk" | "oppBs" | "oppCg" | "oppCs" | "oppCsF" | "oppEr" | "oppGdp" | "oppGf" | "oppGp" | "oppGpPit" | "oppGs" | "oppGsPit" | "oppH" | "oppHPit" | "oppHbp" | "oppHbpPit" | "oppHld" | "oppHr" | "oppHrPit" | "oppIbb" | "oppIbbPit" | "oppL" | "oppMin" | "oppOuts" | "oppPa" | "oppPb" | "oppPc" | "oppPoSo" | "oppPts" | "oppQs" | "oppR" | "oppRPit" | "oppRbi" | "oppSb" | "oppSbF" | "oppSf" | "oppSfPit" | "oppSh" | "oppShPit" | "oppSho" | "oppSo" | "oppSoPit" | "oppSv" | "oppW" | "oppWp" | "outs" | "pa" | "pb" | "pc" | "poSo" | "pts" | "qs" | "r" | "rPit" | "rbi" | "sb" | "sbF" | "sf" | "sfPit" | "sh" | "shPit" | "sho" | "so" | "soPit" | "sv" | "w" | "wp")
	| "ab"
	| "ba"
	| "ops"
	| "era"
	| "po"
	| "poSo"
	| "poTot"
	| "obp"
	| "slg"
	| "tb"
	| "ip"
	| "winp"
	| "fip"
	| "whip"
	| "h9"
	| "hr9"
	| "bb9"
	| "so9"
	| "pc9"
	| "sow"
	| "rfldTot"
	| "csp"
	| "oppAb"
	| "oppBa"
	| "oppObp"
	| "oppSlg"
	| "oppOps"
	| "oppTb"
	| "oppEra"
	| "oppIp"
	| "oppFip"
	| "oppWhip"
	| "oppH9"
	| "oppHr9"
	| "oppBb9"
	| "oppSo9"
	| "oppPc9"
	| "oppSow"
	| "oppCsp";

export type TeamStatAttrByPos =
	| ("a" | "cgF" | "dp" | "e" | "gpF" | "gsF" | "oppA" | "oppCgF" | "oppDp" | "oppE" | "oppGpF" | "oppGsF" | "oppOutsF" | "oppPo" | "outsF" | "po")
	| "ch"
	| "fldp"
	| "rf9"
	| "rfg"
	| "inn"
	| "oppCh"
	| "oppFldp"
	| "oppRf9"
	| "oppRfg"
	| "oppInn";

type PlayerStatAttrString = "keyStats" | "keyStatsShort";

// Arrays indexed by position, like byPos
type PlayerStatAttrByPosDerived =
	| "rfld"
	| "ch"
	| "fldp"
	| "rf9"
	| "rfg"
	| "inn";

// Stats row as stored in the database, in p.stats. rfld is an array like byPos
export type PlayerStats = Record<
	Exclude<
		| ("2b" | "2bPit" | "3b" | "3bPit" | "bb" | "bbPit" | "bf" | "bk" | "bs" | "cg" | "cs" | "csF" | "er" | "gdp" | "gf" | "gp" | "gpPit" | "gs" | "gsPit" | "h" | "hPit" | "hbp" | "hbpPit" | "hld" | "hr" | "hrPit" | "ibb" | "ibbPit" | "l" | "min" | "opp2b" | "opp2bPit" | "opp3b" | "opp3bPit" | "oppBb" | "oppBbPit" | "oppBf" | "oppBk" | "oppBs" | "oppCg" | "oppCs" | "oppCsF" | "oppEr" | "oppGdp" | "oppGf" | "oppGp" | "oppGpPit" | "oppGs" | "oppGsPit" | "oppH" | "oppHPit" | "oppHbp" | "oppHbpPit" | "oppHld" | "oppHr" | "oppHrPit" | "oppIbb" | "oppIbbPit" | "oppL" | "oppMin" | "oppOuts" | "oppPa" | "oppPb" | "oppPc" | "oppPoSo" | "oppPts" | "oppQs" | "oppR" | "oppRPit" | "oppRbi" | "oppSb" | "oppSbF" | "oppSf" | "oppSfPit" | "oppSh" | "oppShPit" | "oppSho" | "oppSo" | "oppSoPit" | "oppSv" | "oppW" | "oppWp" | "outs" | "pa" | "pb" | "pc" | "poSo" | "pts" | "qs" | "r" | "rPit" | "rbi" | "sb" | "sbF" | "sf" | "sfPit" | "sh" | "shPit" | "sho" | "so" | "soPit" | "sv" | "w" | "wp")
		| ("raa" | "rar" | "rbat" | "rbr" | "rfld" | "rpit" | "rpos" | "rrep" | "waa" | "war"),
		"rfld"
	>,
	number | undefined
> &
	Record<
		("a" | "cgF" | "dp" | "e" | "gpF" | "gsF" | "oppA" | "oppCgF" | "oppDp" | "oppE" | "oppGpF" | "oppGsF" | "oppOutsF" | "oppPo" | "outsF" | "po") | "rfld",
		(number | undefined)[]
	> &
	Record<("2bMax" | "2bPitMax" | "3bMax" | "3bPitMax" | "abMax" | "bbMax" | "bbPitMax" | "bfMax" | "bkMax" | "csMax" | "erMax" | "gdpMax" | "gmscMax" | "hMax" | "hPitMax" | "hbpMax" | "hbpPitMax" | "hrMax" | "hrPitMax" | "ibbMax" | "ibbPitMax" | "ipMax" | "paMax" | "pcMax" | "rMax" | "rPitMax" | "rbiMax" | "sbMax" | "sfMax" | "sfPitMax" | "shMax" | "shPitMax" | "soMax" | "soPitMax" | "tbMax" | "wpMax"), PlayerStatMax>;

// Numeric stats can be undefined in historical data from before a stat was tracked (even gp and min)
export type PlayerStatsPlus = Record<
	Exclude<
		| ("2b" | "2bPit" | "3b" | "3bPit" | "bb" | "bbPit" | "bf" | "bk" | "bs" | "cg" | "cs" | "csF" | "er" | "gdp" | "gf" | "gp" | "gpPit" | "gs" | "gsPit" | "h" | "hPit" | "hbp" | "hbpPit" | "hld" | "hr" | "hrPit" | "ibb" | "ibbPit" | "l" | "min" | "opp2b" | "opp2bPit" | "opp3b" | "opp3bPit" | "oppBb" | "oppBbPit" | "oppBf" | "oppBk" | "oppBs" | "oppCg" | "oppCs" | "oppCsF" | "oppEr" | "oppGdp" | "oppGf" | "oppGp" | "oppGpPit" | "oppGs" | "oppGsPit" | "oppH" | "oppHPit" | "oppHbp" | "oppHbpPit" | "oppHld" | "oppHr" | "oppHrPit" | "oppIbb" | "oppIbbPit" | "oppL" | "oppMin" | "oppOuts" | "oppPa" | "oppPb" | "oppPc" | "oppPoSo" | "oppPts" | "oppQs" | "oppR" | "oppRPit" | "oppRbi" | "oppSb" | "oppSbF" | "oppSf" | "oppSfPit" | "oppSh" | "oppShPit" | "oppSho" | "oppSo" | "oppSoPit" | "oppSv" | "oppW" | "oppWp" | "outs" | "pa" | "pb" | "pc" | "poSo" | "pts" | "qs" | "r" | "rPit" | "rbi" | "sb" | "sbF" | "sf" | "sfPit" | "sh" | "shPit" | "sho" | "so" | "soPit" | "sv" | "w" | "wp")
		| ("raa" | "rar" | "rbat" | "rbr" | "rfld" | "rpit" | "rpos" | "rrep" | "waa" | "war")
		| ("ab" | "age" | "ba" | "babip" | "bb9" | "ch" | "csp" | "era" | "fip" | "fldp" | "gmsc" | "h9" | "hr9" | "inn" | "ip" | "iso" | "keyStats" | "keyStatsShort" | "obp" | "ops" | "pc9" | "rf9" | "rfg" | "rfldTot" | "slg" | "so9" | "sow" | "tb" | "whip" | "winp"),
		PlayerStatAttrString | PlayerStatAttrByPosDerived
	>,
	number | undefined
> &
	Record<PlayerStatAttrString, string> &
	Record<
		("a" | "cgF" | "dp" | "e" | "gpF" | "gsF" | "oppA" | "oppCgF" | "oppDp" | "oppE" | "oppGpF" | "oppGsF" | "oppOutsF" | "oppPo" | "outsF" | "po") | PlayerStatAttrByPosDerived,
		(number | undefined)[]
	> &
	Record<("2bMax" | "2bPitMax" | "3bMax" | "3bPitMax" | "abMax" | "bbMax" | "bbPitMax" | "bfMax" | "bkMax" | "csMax" | "erMax" | "gdpMax" | "gmscMax" | "hMax" | "hPitMax" | "hbpMax" | "hbpPitMax" | "hrMax" | "hrPitMax" | "ibbMax" | "ibbPitMax" | "ipMax" | "paMax" | "pcMax" | "rMax" | "rPitMax" | "rbiMax" | "sbMax" | "sfMax" | "sfPitMax" | "shMax" | "shPitMax" | "soMax" | "soPitMax" | "tbMax" | "wpMax"), PlayerStatMax>;

export type Position =
	| "SP"
	| "RP"
	| "C"
	| "1B"
	| "2B"
	| "3B"
	| "SS"
	| "LF"
	| "CF"
	| "RF"
	| "DH";

export type PlayerRatings = {
	hgt: number;
	spd: number;
	hpw: number;
	con: number;
	eye: number;
	gnd: number;
	fly: number;
	thr: number;
	cat: number;
	ppw: number;
	ctl: number;
	mov: number;
	endu: number;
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
	| "spd"
	| "hpw"
	| "con"
	| "eye"
	| "gnd"
	| "fly"
	| "thr"
	| "cat"
	| "ppw"
	| "ctl"
	| "mov"
	| "endu";
