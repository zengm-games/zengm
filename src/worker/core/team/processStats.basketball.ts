import { helpers } from "../../util/index.ts";
import type {
	TeamStatAttr,
	TeamStatType,
	TeamStats,
} from "../../../common/types.ts";

// Some stats were not tracked in historical seasons, so they are missing from the stats row. In that case, anything that depends on them should be undefined too, rather than 0 or NaN.

const ratioOrUndefined = (
	numerator: number | undefined,
	denominator: number | undefined,
) => {
	if (numerator === undefined || denominator === undefined) {
		return undefined;
	}

	return helpers.ratio(numerator, denominator);
};

// Before 3 pointers existed, every field goal was a 2 pointer
const twoPointers = (fg: number | undefined, tp: number | undefined) => {
	if (fg === undefined) {
		return undefined;
	}

	return fg - (tp ?? 0);
};

// Before orb and drb were tracked separately, trb is in the stats row
const totalRebounds = (
	orb: number | undefined,
	drb: number | undefined,
	trb: number | undefined,
) => {
	if (orb === undefined || drb === undefined) {
		return trb;
	}

	return orb + drb;
};

const POSS_STATS = [
	"fg",
	"fga",
	"fta",
	"orb",
	"drb",
	"tov",
	"oppFg",
	"oppFga",
	"oppFta",
	"oppOrb",
	"oppDrb",
	"oppTov",
] as const;

// Possessions estimate, from https://www.basketball-reference.com/about/glossary.html#poss
const poss = (ts: TeamStats): number | undefined => {
	if (POSS_STATS.some((stat) => ts[stat] === undefined)) {
		return undefined;
	}

	return (
		0.5 *
		(ts.fga +
			0.4 * ts.fta -
			1.07 * helpers.ratio(ts.orb, ts.orb + ts.oppDrb) * (ts.fga - ts.fg) +
			ts.tov +
			(ts.oppFga +
				0.4 * ts.oppFta -
				1.07 *
					helpers.ratio(ts.oppOrb, ts.oppOrb + ts.drb) *
					(ts.oppFga - ts.oppFg) +
				ts.oppTov))
	);
};

const processStats = (
	ts: TeamStats,
	stats: Readonly<TeamStatAttr[]>,
	playoffs: boolean,
	statType: TeamStatType,
) => {
	const row: any = {};

	if (ts.gp > 0) {
		for (const stat of stats) {
			let scale = true;
			if (stat === "gp") {
				row.gp = ts.gp;
				scale = false;
			} else if (stat === "fgp") {
				row[stat] = helpers.percentage(ts.fg, ts.fga);
				scale = false;
			} else if (stat === "oppFgp") {
				row[stat] = helpers.percentage(ts.oppFg, ts.oppFga);
				scale = false;
			} else if (stat === "fgpAtRim") {
				row[stat] = helpers.percentage(ts.fgAtRim, ts.fgaAtRim);
				scale = false;
			} else if (stat === "oppFgpAtRim") {
				row[stat] = helpers.percentage(ts.oppFgAtRim, ts.oppFgaAtRim);
				scale = false;
			} else if (stat === "fgpLowPost") {
				row[stat] = helpers.percentage(ts.fgLowPost, ts.fgaLowPost);
				scale = false;
			} else if (stat === "oppFgpLowPost") {
				row[stat] = helpers.percentage(ts.oppFgLowPost, ts.oppFgaLowPost);
				scale = false;
			} else if (stat === "fgpMidRange") {
				row[stat] = helpers.percentage(ts.fgMidRange, ts.fgaMidRange);
				scale = false;
			} else if (stat === "oppFgpMidRange") {
				row[stat] = helpers.percentage(ts.oppFgMidRange, ts.oppFgaMidRange);
				scale = false;
			} else if (stat === "2pp") {
				row[stat] = helpers.percentage(
					twoPointers(ts.fg, ts.tp),
					twoPointers(ts.fga, ts.tpa),
				);
				scale = false;
			} else if (stat === "opp2pp") {
				row[stat] = helpers.percentage(
					twoPointers(ts.oppFg, ts.oppTp),
					twoPointers(ts.oppFga, ts.oppTpa),
				);
				scale = false;
			} else if (stat === "tpp") {
				row[stat] = helpers.percentage(ts.tp, ts.tpa);
				scale = false;
			} else if (stat === "oppTpp") {
				row[stat] = helpers.percentage(ts.oppTp, ts.oppTpa);
				scale = false;
			} else if (stat === "ftp") {
				row[stat] = helpers.percentage(ts.ft, ts.fta);
				scale = false;
			} else if (stat === "oppFtp") {
				row[stat] = helpers.percentage(ts.oppFt, ts.oppFta);
				scale = false;
			} else if (stat === "mov") {
				if (statType === "totals") {
					row.mov = ts.pts - ts.oppPts;
				} else if (ts.gp > 0) {
					row.mov = (ts.pts - ts.oppPts) / ts.gp;
				} else {
					row.mov = 0;
				}
				scale = false;
			} else if (stat === "oppMov") {
				if (statType === "totals") {
					row.oppMov = ts.oppPts - ts.pts;
				} else if (ts.gp > 0) {
					row.oppMov = (ts.oppPts - ts.pts) / ts.gp;
				} else {
					row.oppMov = 0;
				}
				scale = false;
			} else if (stat === "pw") {
				if (ts.pts > 0 || ts.oppPts > 0) {
					row.pw = ts.gp * (ts.pts ** 14 / (ts.pts ** 14 + ts.oppPts ** 14));
				} else {
					row.pw = 0;
				}
				scale = false;
			} else if (stat === "pl") {
				if (ts.pts > 0 || ts.oppPts > 0) {
					row.pl =
						ts.gp - ts.gp * (ts.pts ** 14 / (ts.pts ** 14 + ts.oppPts ** 14));
				} else {
					row.pl = 0;
				}
				scale = false;
			} else if (stat === "ortg") {
				row[stat] = helpers.percentage(ts.pts, poss(ts));
				scale = false;
			} else if (stat === "drtg") {
				row[stat] = helpers.percentage(ts.oppPts, poss(ts));
				scale = false;
			} else if (stat === "nrtg") {
				row[stat] = helpers.percentage(ts.pts - ts.oppPts, poss(ts));
				scale = false;
			} else if (stat === "pace") {
				const possessions = poss(ts);
				if (possessions === undefined || ts.min === undefined) {
					row.pace = undefined;
				} else if (ts.min > 0) {
					row.pace =
						(helpers.effectiveGameLength() * possessions) / (ts.min / 5);
				} else {
					row.pace = 0;
				}
				scale = false;
			} else if (stat === "poss") {
				row.poss = poss(ts);
				scale = false;
			} else if (stat === "tpar") {
				row[stat] = ratioOrUndefined(ts.tpa, ts.fga);
				scale = false;
			} else if (stat === "ftr") {
				row[stat] = ratioOrUndefined(ts.fta, ts.fga);
				scale = false;
			} else if (stat === "tsp") {
				row[stat] = helpers.percentage(ts.pts, 2 * (ts.fga + 0.44 * ts.fta));
				scale = false;
			} else if (stat === "efg") {
				row[stat] = helpers.percentage(ts.fg + 0.5 * (ts.tp ?? 0), ts.fga);
				scale = false;
			} else if (stat === "tovp") {
				row[stat] = helpers.percentage(ts.tov, ts.fga + 0.44 * ts.fta + ts.tov);
				scale = false;
			} else if (stat === "orbp") {
				row[stat] = helpers.percentage(ts.orb, ts.orb + ts.oppDrb);
				scale = false;
			} else if (stat === "ftpFga") {
				row[stat] = ratioOrUndefined(ts.ft, ts.fga);
				scale = false;
			} else if (stat === "oppEfg") {
				row[stat] = helpers.percentage(
					ts.oppFg + 0.5 * (ts.oppTp ?? 0),
					ts.oppFga,
				);
				scale = false;
			} else if (stat === "oppTovp") {
				row[stat] = helpers.percentage(
					ts.oppTov,
					ts.oppFga + 0.44 * ts.oppFta + ts.oppTov,
				);
				scale = false;
			} else if (stat === "drbp") {
				row[stat] = helpers.percentage(ts.drb, ts.drb + ts.oppOrb);
				scale = false;
			} else if (stat === "oppFtpFga") {
				row[stat] = ratioOrUndefined(ts.oppFt, ts.oppFga);
				scale = false;
			} else if (
				stat === "season" ||
				stat === "playoffs" ||
				stat === "dd" ||
				stat === "td" ||
				stat === "qd" ||
				stat === "fxf" ||
				stat === "oppDd" ||
				stat === "oppTd" ||
				stat === "oppQd" ||
				stat === "oppFxf"
			) {
				row[stat] = ts[stat];
				scale = false;
			} else if (stat === "trb") {
				row.trb = totalRebounds(ts.orb, ts.drb, ts.trb);
			} else if (stat === "oppTrb") {
				row.oppTrb = totalRebounds(ts.oppOrb, ts.oppDrb, ts.oppTrb);
			} else if (stat === "2p") {
				row[stat] = twoPointers(ts.fg, ts.tp);
			} else if (stat === "opp2p") {
				row[stat] = twoPointers(ts.oppFg, ts.oppTp);
			} else if (stat === "2pa") {
				row[stat] = twoPointers(ts.fga, ts.tpa);
			} else if (stat === "opp2pa") {
				row[stat] = twoPointers(ts.oppFga, ts.oppTpa);
			} else {
				row[stat] = ts[stat];
			}

			if (scale) {
				// Either the raw stat from database, or something added up above (trb, 2p, 2pa)
				const val = row[stat] ?? ts[stat];
				if (statType === "totals" || val === undefined) {
					row[stat] = val;
				} else if (ts.gp > 0) {
					row[stat] = val / ts.gp;
				} else {
					row[stat] = 0;
				}
			}
		}
	} else {
		for (const stat of stats) {
			if (stat === "season" || stat === "playoffs") {
				row[stat] = ts[stat];
			} else {
				row[stat] = 0;
			}
		}
	}

	// Since they come in same stream, always need to be able to distinguish
	row.playoffs = ts.playoffs ?? playoffs;
	return row;
};

export default processStats;
