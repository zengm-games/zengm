import type { TeamNum } from "../../../common/types.ts";
import { penalties, penaltyTypes } from "./penalties.ts";
import type { PlayerGameSim } from "./types.ts";

type PenaltyBoxEntry = {
	p: PlayerGameSim;
	penalty: (typeof penalties)[number];
	minutesLeft: number;

	// Whether the current segment of this penalty has already been counted as a power play opportunity. A minor has one segment. A double minor has two, since it is served as two consecutive minors. A major starts a new segment after every power play goal, since it does not end when a goal is scored. A segment is only counted if the other team actually has an advantage at some point during it - https://fs.ncaa.org/Docs/stats/Stats_Manuals/IceHockey/2022.pdf section 8
	ppoCounted: boolean;
};

const teamNums: [TeamNum, TeamNum] = [0, 1];

const DOUBLE_MINOR_SEGMENT_MINUTES = penaltyTypes.minor.minutes;

class PenaltyBox {
	onPenaltyOver;
	onPowerPlayOpportunity;

	players: [PenaltyBoxEntry[], PenaltyBoxEntry[]];

	constructor({
		onPenaltyOver,
		onPowerPlayOpportunity,
	}: {
		onPenaltyOver: (arg: { t: TeamNum; p: PlayerGameSim }) => void;
		onPowerPlayOpportunity: (powerPlayTeam: TeamNum) => void;
	}) {
		this.onPenaltyOver = onPenaltyOver;
		this.onPowerPlayOpportunity = onPowerPlayOpportunity;
		this.players = [[], []];
	}

	add(t: TeamNum, p: PlayerGameSim, penalty: (typeof penalties)[number]) {
		const penaltyType = penaltyTypes[penalty.type];

		this.players[t].push({
			p,
			penalty,
			minutesLeft: penaltyType.minutes,

			// Not counted until time passes with an advantage, because even if this seems like a power play, there could be an offsetting penalty set immediately after this
			ppoCounted: false,
		});
	}

	count(t: TeamNum) {
		return this.players[t].length;
	}

	has(t: TeamNum, p: PlayerGameSim) {
		return this.players[t].some((entry) => entry.p === p);
	}

	getPowerPlayTeam() {
		const counts = [this.count(0), this.count(1)] as const;
		let powerPlayTeam: TeamNum | undefined;
		if (counts[0] > counts[1]) {
			powerPlayTeam = 1;
		} else if (counts[1] > counts[0]) {
			powerPlayTeam = 0;
		}

		return {
			powerPlayTeam,
			strengthDifference: Math.abs(counts[0] - counts[1]),
		};
	}

	getShortHandedTeam() {
		const { powerPlayTeam } = this.getPowerPlayTeam();

		if (powerPlayTeam === 0) {
			return 1;
		}

		if (powerPlayTeam === 1) {
			return 0;
		}

		return undefined;
	}

	goal(scoringTeam: TeamNum) {
		const shortHandedTeam = this.getShortHandedTeam();

		// If no team has advantage (such as 4 on 4), then nobody gets out of the penalty box
		if (shortHandedTeam === undefined) {
			return;
		}

		// If it's a shorthanded goal, then nobody gets out of the penalty box
		if (scoringTeam === shortHandedTeam) {
			return;
		}

		// Must have been a power play goal!

		for (const entry of this.players[shortHandedTeam]) {
			const penaltyType = penaltyTypes[entry.penalty.type];
			if (penaltyType.minutesReducedAfterGoal > 0) {
				this.reduceMinutesLeft(entry, penaltyType.minutesReducedAfterGoal);

				// Only let one guy out of the penalty box
				break;
			}
		}

		this.checkIfPenaltiesOver();

		for (const entry of this.players[shortHandedTeam]) {
			// Since a major does not end after a goal, after N goals have been scored during that penalty, it counts as N+1 PPO
			if (entry.penalty.type === "major") {
				entry.ppoCounted = false;
			}
		}
	}

	reduceMinutesLeft(entry: PenaltyBoxEntry, minutes: number) {
		const minutesLeftBefore = entry.minutesLeft;
		entry.minutesLeft = Math.max(0, entry.minutesLeft - minutes);

		// Moving on to the second minor of a double minor is a new PPO
		if (
			entry.penalty.type === "doubleMinor" &&
			minutesLeftBefore > DOUBLE_MINOR_SEGMENT_MINUTES &&
			entry.minutesLeft <= DOUBLE_MINOR_SEGMENT_MINUTES
		) {
			entry.ppoCounted = false;
		}
	}

	advanceClock(minutes: number) {
		if (this.players[0].length === 0 && this.players[1].length === 0) {
			return;
		}

		const shortHandedTeam = this.getShortHandedTeam();

		for (const t of teamNums) {
			for (const entry of this.players[t]) {
				// Some time has passed with an advantage, so this segment of the penalty is a PPO. Check this before reducing minutesLeft, because splitUpAdvanceClock ensures this time was all within the current segment.
				if (t === shortHandedTeam && !entry.ppoCounted) {
					entry.ppoCounted = true;
					this.onPowerPlayOpportunity(t === 0 ? 1 : 0);
				}

				this.reduceMinutesLeft(entry, minutes);
			}
		}

		this.checkIfPenaltiesOver();
	}

	checkIfPenaltiesOver() {
		for (const t of [0, 1] as const) {
			if (this.players[t].length === 0) {
				continue;
			}

			this.players[t] = this.players[t].filter((entry) => {
				if (entry.minutesLeft > 0) {
					return true;
				}

				this.onPenaltyOver({
					t,
					p: entry.p,
				});

				return false;
			});
		}
	}

	splitUpAdvanceClock(minutes: number) {
		if (this.players[0].length === 0 && this.players[1].length === 0) {
			return [minutes];
		}

		const needToStopAt = new Set<number>([minutes]);

		const maybeStopAt = (x: number) => {
			if (x > 0 && x < minutes) {
				needToStopAt.add(x);
			}
		};

		for (const t of [0, 1] as const) {
			for (const entry of this.players[t]) {
				maybeStopAt(entry.minutesLeft);

				// Also stop when a double minor moves on to its second minor, so advanceClock can tell which segment the time was in
				if (entry.penalty.type === "doubleMinor") {
					maybeStopAt(entry.minutesLeft - DOUBLE_MINOR_SEGMENT_MINUTES);
				}
			}
		}

		const minutesArray = Array.from(needToStopAt).sort((a, b) => a - b);

		return minutesArray.map((x, i) => {
			if (i === 0) {
				return x;
			}

			return x - minutesArray[i - 1]!;
		});
	}
}

export default PenaltyBox;
