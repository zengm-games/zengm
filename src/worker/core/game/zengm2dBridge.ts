/**
 * Pont ZenGM -> moteur 2D zengm2d (spec sections 9.4 et 12 ; decision J8).
 *
 * `getResult()` dans play.ts cree un GameSim. Ce module offre un alternatif :
 * `zengm2dResult()` simule le meme match avec le moteur 2D deterministe, a
 * partir des memes equipes GameSim, et renvoie un objet compatible
 * `GameResults` que writeGameStats/gameSimToBoxScore consomme sans changement.
 *
 * Activation : g.get("zengm2d") === "authoritative" (tous les matchs) ou
 * "userOnly" (seulement les matchs des equipes utilisateur). Toute autre
 * valeur (defaut) = moteur ZenGM natif, comportement inchangé.
 *
 * Ce module ne modifie aucun fichier du coeur : il est appele depuis play.ts
 * en un seul point, avec repli automatique sur GameSim en cas d'erreur.
 */
import { MatchSimulation } from "../../../../zengm2d/engine/src/simulation.ts";
import { NBA_CONFIG } from "../../../../zengm2d/engine/src/sportConfig.ts";
import type { MatchResult } from "../../../../zengm2d/engine/src/types.ts";
import type { GameResults } from "../../../common/types.ts";

const heightOf = (p: any): number => p?.heightInMeters ?? 2.0;

/** Convertit un joueur GameSim en ratings moteur (normalises 0..100). */
const playerToRatings = (p: any): number[] => {
	const cr = (name: string): number => {
		const value = p.compositeRating?.[name];
		return typeof value === "number" && Number.isFinite(value) ? value : 0.5;
	};
	// Les composite ratings GameSim sont des proportions (~0..1+) : on ramene a
	// l'echelle 0..100 avec un centrage sur 0.5. Formule documentee (spec 12.2).
	const to100 = (v: number): number => Math.min(100, Math.max(1, 50 + (v - 0.5) * 100));

	const hgt = Math.min(100, Math.max(1, ((heightOf(p) - 1.72) / 0.44) * 100));
	const stre = to100((cr("pace") + cr("athleticism")) / 2);
	const spd = to100(cr("pace"));
	const jmp = to100(cr("athleticism"));
	const endu = to100(cr("endurance"));
	const ins = to100(cr("shootingAtRim"));
	const dnk = to100((cr("shootingAtRim") + cr("athleticism")) / 2);
	const ft = to100(cr("shootingFT"));
	const fg = to100((cr("shootingAtRim") + cr("shootingLowPost") + cr("shootingMidRange")) / 3);
	const tp = to100(cr("shootingThreePointer"));
	const oiq = to100((cr("usage") + cr("passing")) / 2);
	const diq = to100((cr("defense") + cr("defenseInterior") + cr("defensePerimeter")) / 3);
	const drb = to100(cr("dribbling"));
	const pss = to100(cr("passing"));
	const reb = to100(cr("rebounding"));

	return [hgt, stre, spd, jmp, endu, ins, dnk, ft, fg, tp, oiq, diq, drb, pss, reb];
};

const teamToInput = (team: any) => ({
	tid: team.id,
	abbrev: team.abbrev ?? String(team.id),
	name: team.region ? `${team.region} ${team.name ?? ""}`.trim() : undefined,
	players: (team.player ?? []).map((p: any) => ({
		pid: p.pid,
		name: p.name,
		pos: p.pos,
		jerseyNumber: p.jerseyNumber,
		ratings: playerToRatings(p),
		injury: p.injured ? { gamesRemaining: 99 } : undefined,
	})),
});

/**
 * Simule le match avec le moteur 2D et produit un GameResults equivalent.
 * `homeCourtFactor` est applique comme bonus/malus de forme (formFactor).
 */
export const zengm2dResult = (options: {
	gid: number;
	day: number | undefined;
	teams: [any, any];
	homeCourtFactor: number;
	neutralSite: boolean;
	numDaysInFuture?: number;
}): GameResults => {
	const [home, away] = options.teams;
	const seed = `zengm2d:bridge:${options.gid}:${options.day ?? 0}:${home.id}:${away.id}`;

	const homeInput = teamToInput(home);
	const awayInput = teamToInput(away);

	// Avantage du terrain : forme appliquee a l'equipe a domicile.
	if (options.homeCourtFactor !== 1) {
		const factor = Math.min(1.15, Math.max(0.85, options.homeCourtFactor));
		for (const player of homeInput.players) {
			player.formFactor = factor;
		}
	}

	const simulation = new MatchSimulation({
		seed,
		home: homeInput,
		away: awayInput,
		config: NBA_CONFIG,
		recordTrajectory: "none",
		league: { gid: options.gid, day: options.day },
	});
	const result: MatchResult = simulation.run();

	// GameResults compatible writeGameStats.ts:gameSimToBoxScore (spec 9.4).
	const teams = result.boxScore.teams.map((boxTeam, index) => ({
		id: boxTeam.tid,
		ovr: 0,
		won: 0,
		lost: 0,
		tied: 0,
		otl: 0,
		stat: {
			pts: boxTeam.pts,
			fg: boxTeam.fg,
			fga: boxTeam.fga,
			tp: boxTeam.tp,
			tpa: boxTeam.tpa,
			ft: boxTeam.ft,
			fta: boxTeam.fta,
			orb: boxTeam.orb,
			drb: boxTeam.drb,
			ast: boxTeam.ast,
			stl: boxTeam.stl,
			blk: boxTeam.blk,
			tov: boxTeam.tov,
			pf: boxTeam.pf,
		} as any,
		player: boxTeam.players.map((p) => ({
			id: p.pid,
			name: p.name,
			pos: p.pos,
			jerseyNumber: p.jerseyNumber,
			injury: {
				type: p.injured ? "Blessure" : "Healthy",
				gamesRemaining: p.injuryGamesRemaining,
				newThisGame: result.injuries.some((injury) => injury.pid === p.pid && injury.newThisGame),
			},
			stat: {
				gp: p.min > 0 ? 1 : 0,
				gs: p.startedGame ? 1 : 0,
				min: p.min,
				pts: p.pts,
				fg: p.fg,
				fga: p.fga,
				tp: p.tp,
				tpa: p.tpa,
				ft: p.ft,
				fta: p.fta,
				orb: p.orb,
				drb: p.drb,
				ast: p.ast,
				stl: p.stl,
				blk: p.blk,
				tov: p.tov,
				pf: p.pf,
				plusMinus: p.plusMinus,
			} as any,
		})),
	}));

	return {
		gid: options.gid,
		day: options.day as number,
		overtimes: result.overtimes,
		numPlayersOnCourt: 5,
		scoringSummary: result.events
			.filter((event) => event.type === "MAKE")
			.map((event) => ({
				period: event.period,
				team: event.team ?? 0,
				clock: Math.round(event.clock),
				points: (event.data?.value as number) ?? 0,
				text: `${event.data?.shotType === "ft" ? "LF" : `${event.data?.value} pts`} — #${event.playerId}`,
			})),
		team: teams as GameResults["team"],
	} as GameResults;
};
