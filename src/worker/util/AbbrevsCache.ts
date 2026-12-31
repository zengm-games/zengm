import { idb } from "../db/index.ts";
import { g, helpers } from "./index.ts";
import type { TeamSeason } from "../../common/types.ts";

// Abbrevs of teams in past seasons, from team seasons. Either add every (season, tid) needed and then call load, or use loadAll/loadFromRows. After that, get is synchronous.
export class AbbrevsCache {
	// First key is season, second is tid, value is undefined (not loaded, either because tid/season not found or because load not yet called) or string (loaded abbrev)
	// Make these all private after done debugging
	data = new Map<number, Map<number, string | undefined>>();
	state: "init" | "loading" | "loaded" = "init";

	add(season: number, tid: number) {
		if (this.state !== "init") {
			throw new Error("Cannot call add after load");
		}

		const abbrevsByTid = this.data.getOrInsert(season, new Map());
		abbrevsByTid.set(tid, undefined);
	}

	private getFallbackAbbrev(tid: number) {
		return g.get("teamInfoCache")[tid]?.abbrev ?? "???";
	}

	private saveAbbrev(
		abbrevsByTid: Map<number, string | undefined>,
		tid: number,
		abbrev: string | undefined,
	) {
		abbrevsByTid.set(tid, abbrev ?? this.getFallbackAbbrev(tid));
	}

	async load() {
		if (this.state !== "init") {
			throw new Error("Cannot call load multiple times");
		}
		this.state = "loading";

		for (const [season, abbrevsByTid] of this.data) {
			// When should we fetch all for season vs not? I'm not sure what the ideal value is, I just guessed
			const bulkFetch = abbrevsByTid.size >= 6;

			if (bulkFetch) {
				const rows = await idb.merged.teamSeasons.getAll({ season });
				for (const row of rows) {
					if (abbrevsByTid.has(row.tid)) {
						this.saveAbbrev(abbrevsByTid, row.tid, row.abbrev);
					}
				}
			}

			// This handles when there are few abbrevsByTid, or when teamSeason is missing for one of the requested tids
			for (const [tid, existingAbbrev] of abbrevsByTid) {
				if (bulkFetch) {
					if (existingAbbrev === undefined) {
						// If teamSeason existed, it would have been found above
						this.saveAbbrev(abbrevsByTid, tid, undefined);
					}
				} else {
					const row = await idb.merged.teamSeasons.getByTidSeason(tid, season);
					this.saveAbbrev(abbrevsByTid, tid, row?.abbrev);
				}
			}
		}

		this.state = "loaded";
	}

	// Instead of add and load, this loads abbrevs for every team season, or every team in one season. This is for when the players are not known ahead of time.
	async loadAll(season: number | undefined) {
		if (this.state !== "init") {
			throw new Error("Cannot call loadAll after add or load");
		}
		this.state = "loading";

		const rows = await idb.merged.teamSeasons.getAll(
			season === undefined ? undefined : { season },
			{
				map: (ts) => ({ season: ts.season, tid: ts.tid, abbrev: ts.abbrev }),
			},
		);
		this.loadFromRows(rows);
	}

	// Instead of add and load, use abbrevs from team seasons that were already read
	loadFromRows(rows: Pick<TeamSeason, "abbrev" | "season" | "tid">[]) {
		if (this.state !== "init" && this.state !== "loading") {
			throw new Error("Cannot call loadFromRows after load");
		}

		for (const row of rows) {
			const abbrevsByTid = this.data.getOrInsert(row.season, new Map());
			abbrevsByTid.set(row.tid, row.abbrev);
		}

		this.state = "loaded";
	}

	get(season: number, tid: number) {
		if (this.state !== "loaded") {
			throw new Error("Cannot call get before load completes");
		}

		if (tid < 0) {
			return helpers.getAbbrev(tid);
		}

		// Ideally `this.getFallbackAbbrev` would never be needed, because `this.load` would load all abbrevs we need. But since `this.load` is async, it's possible the abbrevs we need change while waiting, like if in the background some other event happens like an AI-AI trade (adding a new transaction, adding a new stats row, etc). In that case, using the abbrev from teamInfoCache should be fine, since any added abbrev should be for the current season.
		return this.data.get(season)?.get(tid) ?? this.getFallbackAbbrev(tid);
	}
}
