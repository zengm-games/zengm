/**
 * Fil narratif laya (basket) : les evenements notables de la journee sont
 * detectes de facon deterministe, notes en batch par le serveur GM (digne d'un
 * article ? niveau de hype ? ton ?), puis rendus par des templates anglais et
 * publies dans le fil d'actualite via logEvent (type "story").
 *
 * S'il n'y a aucun candidat (journee ordinaire), aucun appel reseau n'est fait.
 * Si le serveur GM est absent, la journee ne produit simplement pas d'article :
 * le jeu n'est jamais bloque.
 */
import { PHASE } from "../../../common/constants.ts";
import type { LayaAnswer } from "../../../common/layaGm.ts";
import type { Conditions, GameResults } from "../../../common/types.ts";
import { idb } from "../../db/index.ts";
import { g, helpers, logEvent } from "../../util/index.ts";
import setGameAttributes from "../league/setGameAttributes.ts";
import { layaScoreBatch } from "./layaServer.ts";
import {
	formatStoryText,
	type NarrativeTone,
	type StorySlots,
} from "./narrativeTemplates.basketball.ts";

const MAX_CANDIDATES = 12;
const MAX_ARTICLES = 3;
const BIG_GAME_PTS = 45;
const TRIPLE_DOUBLE = 10;
const BIG_WIN_MARGIN = 30;
const ROOKIE_BREAKOUT_PTS = 25;

export type CandidateKind =
	| "bigGame"
	| "tripleDouble"
	| "bigWin"
	| "rookieBreakout"
	| "playoffsUnderway";

export type Candidate = {
	id: string;
	kind: CandidateKind;
	text: string;
	pids: number[];
	tids: number[];
	slots: StorySlots;
};

export const NARRATIVE_QUESTIONS = {
	news: {
		type: "noul",
		instructions:
			"Decide if this basketball event deserves a league news article. Big performances, triple-doubles, lopsided games and rookie breakouts are newsworthy; ordinary games are not.",
		criteria: {
			false: "ordinary game, no article",
			true: "newsworthy, write an article",
		},
	},
	hype: {
		type: "score",
		instructions:
			"Rate how hyped this basketball storyline should be on the league news feed.",
		criteria: [
			"irrelevant",
			"barely notable",
			"minor",
			"modest",
			"notable",
			"interesting",
			"good story",
			"big story",
			"major story",
			"iconic performance",
		],
	},
	tone: {
		type: "choice",
		instructions: "Pick the tone for the article about this basketball event.",
		criteria: {
			hyped: "enthusiastic, star-driven headline",
			analytical: "numbers and context focused",
			dramatic: "tension, stakes, rivalry",
		},
	},
} as const;

const teamLink = (team: {
	tid: number;
	region: string;
	name: string;
	abbrev: string;
}): string =>
	`<a href="${helpers.leagueUrl(["roster", team.abbrev])}">${team.region} ${team.name}</a>`;

const playerLink = (name: string, pid: number): string =>
	`<a href="${helpers.leagueUrl(["player", pid])}">${name}</a>`;

/**
 * Detection deterministe des candidats du jour (fonction pure sur les resultats ;
 * le lookup rookie, lui, consulte le cache joueurs).
 */
export const detectCandidates = async (
	results: GameResults[],
): Promise<Candidate[]> => {
	const season = g.get("season");
	const teams = await idb.cache.teams.getAll();
	const teamsByTid = new Map(teams.map((t) => [t.tid, t]));

	const bigGames: Candidate[] = [];
	const tripleDoubles: Candidate[] = [];
	const rookieBreakouts: Candidate[] = [];
	const bigWins: Candidate[] = [];

	for (const result of results) {
		for (const side of [0, 1] as const) {
			const t = result.team[side];
			const other = result.team[side === 0 ? 1 : 0];
			const team = teamsByTid.get(t.id);
			if (!team) {
				continue;
			}
			const winner = t.stat.pts > other.stat.pts;
			const margin = Math.abs(t.stat.pts - other.stat.pts);

			for (const p of t.player) {
				const stat = p.stat;
				if (!stat || typeof stat.pts !== "number") {
					continue;
				}
				const slots: StorySlots = {
					link: playerLink(p.name, p.id),
					name: p.name,
					pts: stat.pts,
					trb: stat.trb ?? 0,
					ast: stat.ast ?? 0,
					winnerLink: teamLink(team),
					winnerName: `${team.region} ${team.name}`,
					loserLink: "",
					loserName: "",
					margin,
				};

				if (stat.pts >= BIG_GAME_PTS) {
					bigGames.push({
						id: `bigGame-${p.id}-${result.gid}`,
						kind: "bigGame",
						text: `${p.name} scored ${stat.pts} points with ${stat.trb ?? 0} rebounds and ${stat.ast ?? 0} assists for the ${team.region} ${team.name} in a ${winner ? "win" : "loss"} against the other team.`,
						pids: [p.id],
						tids: [t.id],
						slots,
					});
				}
				if (
					stat.pts >= TRIPLE_DOUBLE &&
					(stat.trb ?? 0) >= TRIPLE_DOUBLE &&
					(stat.ast ?? 0) >= TRIPLE_DOUBLE
				) {
					tripleDoubles.push({
						id: `tripleDouble-${p.id}-${result.gid}`,
						kind: "tripleDouble",
						text: `${p.name} recorded a triple-double: ${stat.pts} points, ${stat.trb} rebounds, ${stat.ast} assists for the ${team.region} ${team.name}.`,
						pids: [p.id],
						tids: [t.id],
						slots,
					});
				}
				if (stat.pts >= ROOKIE_BREAKOUT_PTS) {
					const player = await idb.cache.players.get(p.id);
					if (player && season - player.draft.year <= 1) {
						rookieBreakouts.push({
							id: `rookieBreakout-${p.id}-${result.gid}`,
							kind: "rookieBreakout",
							text: `Rookie ${p.name} scored ${stat.pts} points with ${stat.trb ?? 0} rebounds and ${stat.ast ?? 0} assists for the ${team.region} ${team.name}.`,
							pids: [p.id],
							tids: [t.id],
							slots,
						});
					}
				}
			}

			if (margin >= BIG_WIN_MARGIN && winner) {
				const loserTeam = teamsByTid.get(other.id);
				bigWins.push({
					id: `bigWin-${result.gid}-${t.id}`,
					kind: "bigWin",
					text: `The ${team.region} ${team.name} beat the ${loserTeam?.region ?? "opponent"} ${loserTeam?.name ?? ""} by ${margin} points, ${t.stat.pts} to ${other.stat.pts}.`,
					pids: [],
					tids: [t.id, other.id],
					slots: {
						link: teamLink(team),
						name: `${team.region} ${team.name}`,
						pts: t.stat.pts,
						trb: 0,
						ast: 0,
						winnerLink: teamLink(team),
						winnerName: `${team.region} ${team.name}`,
						loserLink: loserTeam ? teamLink(loserTeam) : "the opponent",
						loserName: loserTeam
							? `${loserTeam.region} ${loserTeam.name}`
							: "the opponent",
						margin,
					},
				});
			}
		}
	}

	// Diversite : au plus 3 big games (les plus gros scores), 2 triple-doubles,
	// 2 breakouts, 2 negliges par journee.
	const byPoints = (a: Candidate, b: Candidate) => b.slots.pts - a.slots.pts;
	return [
		...bigGames.sort(byPoints).slice(0, 3),
		...tripleDoubles.sort(byPoints).slice(0, 2),
		...rookieBreakouts.sort(byPoints).slice(0, 2),
		...bigWins.slice(0, 2),
	].slice(0, MAX_CANDIDATES);
};

const firstDayOfPlayoffs = (results: GameResults[]): Candidate | null => {
	const winningTeamTid =
		results[0]?.team[0].stat.pts > results[0]?.team[1].stat.pts ? 0 : 1;
	const t = results[0]?.team[winningTeamTid];
	const other = results[0]?.team[winningTeamTid === 0 ? 1 : 0];
	if (!t || !other) {
		return null;
	}
	const margin = Math.abs(t.stat.pts - other.stat.pts);
	return {
		id: `playoffs-${g.get("season")}`,
		kind: "playoffsUnderway",
		text: `The playoffs are underway. ${t.stat.pts}-${other.stat.pts} in the opening game.`,
		pids: [],
		tids: [t.id, other.id],
		slots: {
			link: "",
			name: "",
			pts: 0,
			trb: 0,
			ast: 0,
			winnerLink: "",
			winnerName: "",
			loserLink: "",
			loserName: "",
			margin,
		},
	};
};

export const runGmNarrative = async (
	results: GameResults[],
	conditions?: Conditions,
): Promise<void> => {
	if (results.length === 0) {
		return;
	}

	const candidates = await detectCandidates(results);

	// Recit d'ouverture des playoffs : une seule fois par saison (drapeau
	// persiste dans les gameAttributes pour survivre au rechargement).
	if (g.get("phase") === PHASE.PLAYOFFS) {
		const key = `playoffs-${g.get("season")}`;
		const flags = (g.get("layaPhaseStory") ?? {}) as Record<string, boolean>;
		if (!flags[key]) {
			const candidate = firstDayOfPlayoffs(results);
			if (candidate) {
				candidates.unshift(candidate);
			}
			flags[key] = true;
			await setGameAttributes({ layaPhaseStory: flags });
		}
	}

	if (candidates.length === 0) {
		return;
	}

	const answers = await layaScoreBatch(
		candidates.map((c) => ({ id: c.id, text: c.text })),
		{ ...NARRATIVE_QUESTIONS },
	);
	if (answers === null) {
		// Serveur GM absent : pas d'article aujourd'hui, journee non bloquee.
		return;
	}

	const scored = candidates
		.map((candidate) => {
			const answer = answers[candidate.id] ?? {};
			return { candidate, ...readAnswers(answer) };
		})
		.filter((entry) => entry.newsworthy)
		.sort((a, b) => b.hype - a.hype)
		.slice(0, MAX_ARTICLES);

	for (const { candidate, hype, tone } of scored) {
		logEvent(
			{
				type: "story",
				text: formatStoryText(candidate.kind, tone, candidate.slots),
				pids: candidate.pids.length > 0 ? candidate.pids : undefined,
				tids: candidate.tids,
				score: 8 + Math.min(9, Math.round(hype)),
				saveToDb: true,
				showNotification: hype >= 8,
			},
			conditions,
		);
	}
};

export const readAnswers = (
	answer: Record<string, LayaAnswer>,
): { newsworthy: boolean; hype: number; tone: NarrativeTone } => {
	const noul = answer.news;
	const score = answer.hype;
	const tone = answer.tone;
	return {
		newsworthy: noul ? noul.noul !== undefined && noul.noul > 0.5 : false,
		hype: score?.score ?? 0,
		tone:
			tone?.choice === "analytical" ||
			tone?.choice === "dramatic" ||
			tone?.choice === "hyped"
				? tone.choice
				: "hyped",
	};
};
