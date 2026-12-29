import { zengm } from "./simTeams.ts";
import type { AdvancedStats, Stats } from "./types.ts";

// Advanced stats for simmed games, calculated by the same code as in the game. This only works in a worker thread started by Pool.

const { g, player, team } = zengm;

type PlayerRow = { pid: number; tid: number; pos: string; stats: Stats };
type TeamRow = { tid: number; stats: Stats; opp: Stats };

const toPlayerObject = ({ pid, pos, stats, tid }: PlayerRow) => {
	const p: any = {
		pid,
		tid,
		draft: { year: 0 },
		retiredYear: Infinity,
		ratings: [{ pos }],
		stats: [],
		statsTids: [],
	};
	player.addStatsRow(p, g.get("season"), false);
	Object.assign(p.stats[0], stats);
	return p;
};

const toTeamStatsRow = ({ opp, stats, tid }: TeamRow) => ({
	...team.genStatsRow(tid),
	...stats,
	...Object.fromEntries(
		Object.entries(opp).map(([key, value]) => [
			`opp${zengm.helpers.upperCaseFirstLetter(key)}`,
			value,
		]),
	),
});

export const getAdvancedStats = async (
	players: PlayerRow[],
	teams: TeamRow[],
): Promise<Map<number, AdvancedStats>> => {
	await zengm.resetCache({
		players: players.map(toPlayerObject),
		teams: teams.map(({ tid }) => ({ tid, disabled: false })),
		teamStats: teams.map(toTeamStatsRow),
	});
	await zengm.advStats();

	return new Map(
		(await zengm.idb.cache.players.getAll()).map((p: any) => {
			const row = p.stats[0];
			return [
				p.pid,
				{
					per: row.per,
					ws: row.ows + row.dws,
					bpm: row.obpm + row.dbpm,
					vorp: row.vorp,
					usgp: row.usgp,
				},
			];
		}),
	);
};
