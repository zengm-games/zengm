import type { ScheduleGameWithoutKey } from "../../../common/types.ts";
import type formatScheduledEvents from "./formatScheduledEvents.ts";
import type { Basketball } from "./loadData.basketball.ts";
import oldAbbrevTo2020BBGMAbbrev from "./oldAbbrevTo2020BBGMAbbrev.ts";

export const formatSchedule = (
	schedule: NonNullable<Basketball["inProgressSeason"]>["schedule"],
	initialTeams: ReturnType<typeof formatScheduledEvents>["initialTeams"],
): ScheduleGameWithoutKey[] => {
	const tidsByAbbrev = new Map<string, number>();
	for (const t of initialTeams) {
		if (!t.disabled) {
			tidsByAbbrev.set(oldAbbrevTo2020BBGMAbbrev(t.srID), t.tid);
		}
	}

	const getTid = (abbrev: string) => {
		const tid = tidsByAbbrev.get(abbrev);
		if (tid === undefined) {
			throw new Error(`No team found for ${abbrev}`);
		}
		return tid;
	};

	return schedule.map(({ day, homeAbbrev, awayAbbrev }) => ({
		day,
		homeTid: getTid(homeAbbrev),
		awayTid: getTid(awayAbbrev),
	}));
};
