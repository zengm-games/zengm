/**
 * Construction du contexte franchise (`zengm2d.gm-context.v1`) depuis la ligue,
 * pour le pont laya GM. Basketball uniquement (importe par le dispatch bySport).
 *
 * Le contexte est volontairement limite aux champs du contrat v1 : le modele
 * recoit le rendu textuel canonique de `contract.py` (to_prompt_text).
 */
import { OVR_RESCALE_OFFSET, PHASE } from "../../../common/constants.ts";
import {
	LAYA_GM_CONTEXT_SCHEMA,
	type LayaGmContext,
} from "../../../common/layaGm.ts";
import type { Player, Team } from "../../../common/types.ts";
import { last } from "../../../common/utils.ts";
import { idb } from "../../db/index.ts";
import { g } from "../../util/index.ts";
import { team } from "../index.ts";

const PHASE_NAMES: Record<number, string> = {
	[PHASE.PRESEASON]: "preseason",
	[PHASE.REGULAR_SEASON]: "regular",
	[PHASE.AFTER_TRADE_DEADLINE]: "regular",
	[PHASE.PLAYOFFS]: "playoffs",
	[PHASE.DRAFT_LOTTERY]: "draft_lottery",
	[PHASE.DRAFT]: "draft",
	[PHASE.AFTER_DRAFT]: "after_draft",
	[PHASE.RESIGN_PLAYERS]: "resign_players",
	[PHASE.FREE_AGENCY]: "free_agency",
};

const avg = (values: number[]): number =>
	values.length > 0
		? values.reduce((sum, value) => sum + value, 0) / values.length
		: 0;

export const buildFranchiseContext = async (
	teamInfo: Team,
	day: number | undefined,
): Promise<LayaGmContext> => {
	const season = g.get("season");
	const phase = g.get("phase");

	const [teamSeasonRow] = await idb.cache.teamSeasons.indexGetAll(
		"teamSeasonsByTidSeason",
		[
			[teamInfo.tid, season],
			[teamInfo.tid, season],
		],
	);

	const players = await idb.cache.players.indexGetAll(
		"playersByTid",
		teamInfo.tid,
	);
	const active = players.filter((p: Player) => p.tid === teamInfo.tid);

	const ages = active.map((p) => season - p.born.year);
	const ovrs = active.map((p) => last(p.ratings).ovr);
	const sortedByOvr = [...active]
		.sort((a, b) => last(b.ratings).ovr - last(a.ratings).ovr)
		.slice(0, 5);
	const injuredCount = active.filter((p) => p.injury.gamesRemaining > 0).length;

	const payroll = await team.getPayroll(teamInfo.tid);
	const salaryCap = g.get("salaryCap");
	const luxuryTaxLine = g.get("luxuryPayroll");

	const draftPicks = await idb.cache.draftPicks.indexGetAll(
		"draftPicksByTid",
		teamInfo.tid,
	);
	const draftPicksNext = draftPicks.filter(
		(dp) => dp.season === season + 1,
	).length;

	const wins = teamSeasonRow ? teamSeasonRow.won : 0;
	const losses = teamSeasonRow ? teamSeasonRow.lost : 0;
	const played = wins + losses;
	const numGames = g.get("numGames");
	const gamesLeft =
		phase === PHASE.REGULAR_SEASON || phase === PHASE.AFTER_TRADE_DEADLINE
			? Math.max(0, numGames - played)
			: 0;

	return {
		schema: LAYA_GM_CONTEXT_SCHEMA,
		teamId: teamInfo.tid,
		abbrev: teamInfo.abbrev,
		record: { wins, losses },
		winPct: played > 0 ? wins / played : 0.5,
		gamesLeft,
		finances: {
			capSpace: Math.round((salaryCap - payroll) * 10) / 10,
			payroll: Math.round(payroll * 10) / 10,
			luxuryTaxLine: Math.round(luxuryTaxLine * 10) / 10,
			overTax: payroll > luxuryTaxLine,
		},
		roster: {
			size: active.length,
			avgAge: Math.round(avg(ages) * 10) / 10,
			coreAge:
				Math.round(avg(sortedByOvr.map((p) => season - p.born.year)) * 10) / 10,
			// Legacy overall scale: the GM rules thresholds (62/58) and their Python
			// twin (zengm2d/gm/rules.py) are calibrated on it.
			starOvr: ovrs.length > 0 ? Math.max(...ovrs) - OVR_RESCALE_OFFSET : 0,
			injuredCount,
			draftPicksNext,
		},
		phase: PHASE_NAMES[phase] ?? "regular",
		seed: day ?? 0,
	};
};

/** Contextes de toutes les franchises actives (equipe utilisateur exclue par l'appelant). */
export const buildFranchiseContexts = async (
	tids: number[],
	day: number | undefined,
): Promise<LayaGmContext[]> => {
	const teams = await idb.cache.teams.getAll();
	const byTid = new Map(teams.map((t) => [t.tid, t]));
	const contexts: LayaGmContext[] = [];
	for (const tid of tids) {
		const teamInfo = byTid.get(tid);
		if (teamInfo && !teamInfo.disabled) {
			contexts.push(await buildFranchiseContext(teamInfo, day));
		}
	}
	return contexts;
};
