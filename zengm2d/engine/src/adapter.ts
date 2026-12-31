/**
 * Adaptateur minimal de lecture d'une sauvegarde ZenGM (spec section 9.4).
 *
 * Ce module ne fait que traduire les donnees d'une ligue vers les entrees du
 * moteur, et valider l'etat avant toute simulation. Il n'ecrit jamais en base :
 * l'ecriture (box score, statistiques de saison) appartient a `integration/`.
 */
import { CorruptedLeagueStateError, InsufficientRosterError } from "./errors.ts";
import type { PlayerInput, TeamInput } from "./types.ts";

export type AdapterLeagueLike = {
	players?: unknown[];
	teams?: unknown[];
	season?: number;
};

export type AdapterPlayerLike = {
	pid: number;
	name?: string;
	firstName?: string;
	lastName?: string;
	pos?: string;
	ratings?: number[];
	jerseyNumber?: number;
	injury?: { gamesRemaining?: number; type?: string; playingThrough?: boolean };
	tid?: number;
};

const asNumberArray = (value: unknown): number[] | null => {
	if (!Array.isArray(value)) {
		return null;
	}
	for (const v of value) {
		if (typeof v !== "number" || !Number.isFinite(v)) {
			return null;
		}
	}
	return value as number[];
};

export const arrayToPlayerInput = (player: AdapterPlayerLike): PlayerInput => {
	const ratings = asNumberArray(player.ratings);
	if (!ratings) {
		throw new CorruptedLeagueStateError(
			`Joueur ${player.pid} : champ "ratings" manquant ou invalide (sauvegarde corrompue ?)`,
		);
	}
	const name =
		player.name ??
		[player.firstName ?? "", player.lastName ?? ""].join(" ").trim() ??
		`Joueur ${player.pid}`;
	return {
		pid: player.pid,
		name: name.length > 0 ? name : `Joueur ${player.pid}`,
		pos: player.pos,
		jerseyNumber: player.jerseyNumber,
		ratings,
		injury:
			player.injury && typeof player.injury.gamesRemaining === "number" && player.injury.gamesRemaining > 0
				? { gamesRemaining: player.injury.gamesRemaining, playingThrough: player.injury.playingThrough }
				: undefined,
	};
};

export const validateLeagueState = (league: AdapterLeagueLike): void => {
	if (!league || !Array.isArray(league.players) || !Array.isArray(league.teams)) {
		throw new CorruptedLeagueStateError(
			"Etat de ligue invalide : les listes 'players' et 'teams' sont requises",
		);
	}
	for (const player of league.players as AdapterPlayerLike[]) {
		if (typeof player.pid !== "number") {
			throw new CorruptedLeagueStateError("Etat de ligue invalide : joueur sans identifiant numerique");
		}
	}
};

/**
 * Construit les entrees du moteur pour deux equipes. Les joueurs sont filtres
 * par `tid` et convertis ; l'effectif disponible est verifie avant simulation.
 */
export const leagueToMatchInputs = (
	league: AdapterLeagueLike,
	homeTid: number,
	awayTid: number,
	options?: { minAvailable?: number },
): { home: TeamInput; away: TeamInput } => {
	validateLeagueState(league);
	const teams = (league.teams ?? []) as Array<{ tid: number; abbrev?: string; name?: string; region?: string }>;
	const find = (tid: number) => teams.find((t) => t.tid === tid);
	const homeTeam = find(homeTid);
	const awayTeam = find(awayTid);
	if (!homeTeam || !awayTeam) {
		throw new CorruptedLeagueStateError(
			`Equipe introuvable dans la sauvegarde (home=${homeTid}, away=${awayTid})`,
		);
	}
	const build = (team: { tid: number; abbrev?: string; region?: string; name?: string }): TeamInput => {
		const roster = ((league.players ?? []) as AdapterPlayerLike[]).filter((p) => p.tid === team.tid);
		const players = roster.map(arrayToPlayerInput);
		const minAvailable = options?.minAvailable ?? 5;
		const available = players.filter((p) => !p.injury || p.injury.gamesRemaining <= 0);
		if (available.length < minAvailable) {
			throw new InsufficientRosterError(
				`Equipe ${team.abbrev ?? team.tid} : ${available.length} joueur(s) disponible(s), ${minAvailable} requis`,
			);
		}
		return {
			tid: team.tid,
			abbrev: team.abbrev ?? String(team.tid),
			name: team.name ?? (team.region ? `${team.region} ${team.abbrev ?? ""}`.trim() : undefined),
			players,
		};
	};
	return { home: build(homeTeam), away: build(awayTeam) };
};
