/**
 * Re-export des generateurs deterministes : les tests consomment le meme code
 * que le CLI, la calibration et la demonstration.
 */
export {
	syntheticLeague,
	syntheticPlayer,
	syntheticTeam,
	syntheticTeams,
} from "../src/synthetic.ts";
