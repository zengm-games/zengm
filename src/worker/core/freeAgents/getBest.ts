import { g } from "../../util/index.ts";
import type { PlayerWithoutKey } from "../../../common/types.ts";
import { ROSTER_FIT_BY_POSITION } from "../../../common/constants.ts";
import { getTeamOvrDiffs } from "../team/rosterFit.ts";
import { last, maxBy } from "../../../common/utils.ts";
import { bySport } from "../../../common/sportFunctions.ts";
import { getContractDemand } from "../contract/index.ts";

// In some sports, extra check for certain important rare positions in case the only one was traded away. These should only be positions with weird unique skills, where you can't replace them easily with another position. Value is the number of players that should be at each position.
export const KEY_POSITIONS_NEEDED = bySport<Record<string, number> | undefined>(
	{
		baseball: undefined,
		basketball: undefined,
		football: { QB: 2, K: 1, P: 1 },
		hockey: { G: 2 },
	},
);

// Find the best available free agent for a team.
// playersAvailable should be sorted - best players first, worst players last.
// If payroll is not supplied, don't do salary cap check (like when creating new league).
const getBest = <T extends PlayerWithoutKey>(
	playersOnRoster: T[],
	playersAvailable: T[],
	payroll?: number,
): T | undefined => {
	const maxRosterSize = g.get("maxRosterSize");
	const minContract = g.get("minContract");
	const salaryCap = g.get("salaryCap");
	const salaryCapType = g.get("salaryCapType");
	const numActiveTeams = g.get("numActiveTeams");

	const skipSalaryCapCheck =
		salaryCapType === "none" && Math.random() < 2 / numActiveTeams;

	let keyPositionsNeededCache: Set<string> | undefined;
	const getKeyPositionsNeeded = () => {
		if (KEY_POSITIONS_NEEDED) {
			if (keyPositionsNeededCache) {
				return keyPositionsNeededCache;
			}

			const allKeyPositionsNeeded = Object.keys(KEY_POSITIONS_NEEDED);
			const positionCounts: Record<
				"injured" | "healthy",
				Record<string, number>
			> = {
				injured: {},
				healthy: {},
			};

			for (const p of playersOnRoster) {
				const pos = last(p.ratings).pos;
				const injured = p.injury.gamesRemaining > 0;
				const object = positionCounts[injured ? "injured" : "healthy"];
				object[pos] ??= 0;
				object[pos] += 1;
			}

			keyPositionsNeededCache = new Set(
				allKeyPositionsNeeded.filter((pos) => {
					const injured = positionCounts.injured[pos] ?? 0;
					const healthy = positionCounts.healthy[pos] ?? 0;

					// If we already have 4 injured ones, maybe don't sign another? idk
					if (injured >= 4) {
						return false;
					}

					return (
						healthy === 0 || healthy + injured < KEY_POSITIONS_NEEDED[pos]!
					);
				}),
			);

			return keyPositionsNeededCache;
		}
	};

	const canAdd = (p: T) => {
		const { amount } = getContractDemand(p);
		const salaryCapCheck =
			payroll === undefined ||
			skipSalaryCapCheck ||
			amount + payroll <= salaryCap;

		// Don't sign minimum contract players to fill out the roster
		const shouldAddPlayerNormal = salaryCapCheck && amount > minContract;
		const shouldAddPlayerMinContract =
			amount <= minContract && playersOnRoster.length < maxRosterSize - 2;

		// If none of the other checks were true and we can afford this player and it's at a position we have nobody at (like hockey goalie), go for it
		const shouldAddPlayerPosition =
			p.injury.gamesRemaining === 0 &&
			!shouldAddPlayerNormal &&
			!shouldAddPlayerMinContract &&
			(salaryCapCheck || amount <= minContract) &&
			getKeyPositionsNeeded()?.has(last(p.ratings).pos);

		return (
			shouldAddPlayerNormal ||
			shouldAddPlayerPosition ||
			shouldAddPlayerMinContract
		);
	};

	if (!ROSTER_FIT_BY_POSITION) {
		return playersAvailable.find(canAdd);
	}

	// playersAvailable is sorted by value. So if we hit a player at a minimum contract at a position, no player with lower value needs to be considered
	const seenMinContractAtPos = new Set();
	const candidates = playersAvailable.filter((p) => {
		const pos = last(p.ratings).pos;
		if (seenMinContractAtPos.has(pos)) {
			return false;
		}

		if (
			getContractDemand(p).amount <= minContract &&
			p.injury.gamesRemaining === 0
		) {
			seenMinContractAtPos.add(pos);
		}

		// Do this before getTeamOvrDiffs, because that is slow and usually a team can only afford a few players
		return canAdd(p);
	});
	if (candidates.length === 0) {
		return;
	}

	const teamOvrDiffs = getTeamOvrDiffs(playersOnRoster, candidates);
	return maxBy(
		candidates.map((p, i) => ({ p, teamOvrDiff: teamOvrDiffs[i]! })),
		"teamOvrDiff",
	)?.p;
};

export default getBest;
