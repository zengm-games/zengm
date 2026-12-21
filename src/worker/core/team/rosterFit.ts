import { PLAYER } from "../../../common/constants.ts";
import type { Player, PlayerWithoutKey } from "../../../common/types.ts";
import { last } from "../../../common/utils.ts";
import { idb } from "../../db/index.ts";
import { g, helpers } from "../../util/index.ts";
import { player } from "../index.ts";
import { getReplacementValues, prepareWholeRoster } from "./ovr.ts";
import type { PreparedRoster, ReplacementValues } from "./ovrByPosFactory.ts";

// The lowest a team scales the value of a player it receives in a trade, for a player it has little use for, like a backup QB behind a better starter
const MIN_TRADE_FIT = 0.6;

type FitPlayer = Pick<PlayerWithoutKey, "injury" | "ratings" | "value">;

const toTeamOvrPlayer = (p: FitPlayer) => {
	const ratings = last(p.ratings);
	return {
		injury: p.injury,
		value: p.value,
		ratings: {
			ovr: player.fuzzRating(ratings.ovr, ratings.fuzz),
			ovrs: player.fuzzOvrs(ratings.ovrs, ratings.fuzz),
			pos: ratings.pos,
		},
	};
};

type TeamOvrPlayer = ReturnType<typeof toTeamOvrPlayer>;

const prepareRoster = (
	players: TeamOvrPlayer[],
	replacementValues?: ReplacementValues,
) => {
	if (!prepareWholeRoster) {
		throw new Error("Roster fit is not used in this sport");
	}

	return prepareWholeRoster(players, replacementValues);
};

// Replacement level comes from the players a team could get: everyone on a team, plus free agents. Draft prospects are left out, since they aren't available until they're drafted.
export const loadReplacementValues = async () => {
	if (!getReplacementValues) {
		throw new Error("Roster fit is not used in this sport");
	}

	const players = await idb.cache.players.indexGetAll("playersByTid", [
		PLAYER.FREE_AGENT,
		Infinity,
	]);
	return getReplacementValues(
		players.map((p) => ({ value: p.value, ratings: last(p.ratings) })),
		g.get("numActiveTeams"),
	);
};

// How much team ovr (counting the whole roster, rated by value) goes up when each of players is added to teamPlayers. With replacementValues, like in the draft, each player counts only for his value over replacement.
export const getTeamOvrDiffs = (
	teamPlayers: FitPlayer[],
	players: FitPlayer[],
	replacementValues?: ReplacementValues,
) => {
	const prepared = prepareRoster(
		teamPlayers.map(toTeamOvrPlayer),
		replacementValues,
	);
	return players.map((p) => prepared.getDiff(toTeamOvrPlayer(p)));
};

const median = (values: number[]) => {
	const sorted = values.toSorted((a, b) => a - b);
	return sorted[Math.floor(sorted.length / 2)]!;
};

type CachedTeam = {
	playersByPid: Map<number, TeamOvrPlayer>;
	prepared: PreparedRoster;
};

// Compares how much a player adds to a team with how much he would add to a typical team. Rosters are read once and cached, so call invalidate when they change. Player ratings and values are assumed not to change while it's in use.
export class RosterFitCalculator {
	private teamOvrPlayersByPid = new Map<number, TeamOvrPlayer>();
	private teamsByTid = new Map<number, CachedTeam>();
	private typicalDiffByPid = new Map<number, number>();

	invalidate(tids: number[] | "all") {
		if (tids === "all") {
			this.teamsByTid.clear();
		} else {
			for (const tid of tids) {
				this.teamsByTid.delete(tid);
			}
		}

		// Depends on every team's roster
		this.typicalDiffByPid.clear();
	}

	private getTeamOvrPlayer(p: Player) {
		let teamOvrPlayer = this.teamOvrPlayersByPid.get(p.pid);
		if (!teamOvrPlayer) {
			teamOvrPlayer = toTeamOvrPlayer(p);
			this.teamOvrPlayersByPid.set(p.pid, teamOvrPlayer);
		}
		return teamOvrPlayer;
	}

	private async getTeam(tid: number) {
		let team = this.teamsByTid.get(tid);
		if (!team) {
			const players = await idb.cache.players.indexGetAll("playersByTid", tid);
			const playersByPid = new Map(
				players.map((p) => [p.pid, this.getTeamOvrPlayer(p)]),
			);
			team = {
				playersByPid,
				prepared: prepareRoster(Array.from(playersByPid.values())),
			};
			this.teamsByTid.set(tid, team);
		}
		return team;
	}

	private getExcluded(team: CachedTeam, pidsExcluded: number[]) {
		return pidsExcluded.map((pid) => {
			const p = team.playersByPid.get(pid);
			if (!p) {
				throw new Error(`Player ${pid} is not on the team`);
			}
			return p;
		});
	}

	// How much p adds to team tid, which may be his own team
	async getTeamOvrDiff(p: Player, tid: number) {
		const team = await this.getTeam(tid);
		const excluded = tid === p.tid ? this.getExcluded(team, [p.pid]) : [];
		return team.prepared.getDiff(this.getTeamOvrPlayer(p), excluded);
	}

	// How much p would add to the median team, other than his own
	async getTypicalTeamOvrDiff(p: Player) {
		let typicalDiff = this.typicalDiffByPid.get(p.pid);
		if (typicalDiff === undefined) {
			const teams = await idb.cache.teams.getAll();
			const diffs = [];
			for (const t of teams) {
				if (!t.disabled && t.tid !== p.tid) {
					diffs.push(await this.getTeamOvrDiff(p, t.tid));
				}
			}
			typicalDiff = median(diffs);
			this.typicalDiffByPid.set(p.pid, typicalDiff);
		}
		return typicalDiff;
	}

	// For each player team tid receives in a trade, how much he adds to the team after the trade relative to a typical team, between MIN_TRADE_FIT and 1. Never above 1, because then a team that needs a player would pay more for him than his own team asks, and the user could profit by buying a player and selling him to that team. Incoming players are added best first, so a second player at the same position counts as a backup to the first.
	async getTradeFits(tid: number, playersAdd: Player[], pidsRemove: number[]) {
		const sorted = playersAdd.toSorted((a, b) => b.value - a.value);
		const team = await this.getTeam(tid);
		const excluded = this.getExcluded(team, pidsRemove);

		let prepared = team.prepared;
		const added: TeamOvrPlayer[] = [];

		const fits = new Map<number, number>();
		for (const p of sorted) {
			const teamOvrPlayer = this.getTeamOvrPlayer(p);
			const diff = prepared.getDiff(teamOvrPlayer, excluded);
			const typicalDiff = await this.getTypicalTeamOvrDiff(p);

			let fit;
			if (typicalDiff > 0) {
				fit = helpers.bound(diff / typicalDiff, MIN_TRADE_FIT, 1);
			} else {
				// Wouldn't help a typical team at all, so there's nothing to compare to
				fit = 1;
			}
			fits.set(p.pid, fit);

			// The next incoming player joins a roster that includes this one. Receiving several players is less common, so this isn't cached.
			added.push(teamOvrPlayer);
			if (added.length < sorted.length) {
				prepared = prepareRoster([...team.playersByPid.values(), ...added]);
			}
		}
		return fits;
	}
}
