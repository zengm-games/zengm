import path from "node:path";
import { build } from "rolldown";
import { jsonUrlsDefine } from "../../tools/lib/jsonUrls.ts";
import { sportFunctions } from "../../tools/lib/rolldownPlugins/sportFunctions.ts";

const ENTRY = "scorecard-entry";

// Everything we use from the actual source code. This is done with a fake entry file rather than normal imports because files outside of src can't import from src without confusing TypeScript.

// What scorecard.ts needs. This also has to work with the source code of other branches, see branch.ts
const getScorecardCode = (src: string) => `
import "fake-indexeddb/auto";
import "${src}/test/setup.ts";
import "${src}/worker/index.ts";
export { default as GameSim } from "${src}/worker/core/GameSim.basketball/index.ts";
export { player, realRosters, team } from "${src}/worker/core/index.ts";
export { createRandomPlayers } from "${src}/worker/core/league/create/createRandomPlayers.ts";
export { default as heightToRating } from "${src}/worker/core/player/heightToRating.ts";
export { getRosterOrderByPid } from "${src}/worker/core/team/rosterAutoSort.basketball.ts";
export { processTeam } from "${src}/worker/core/game/loadTeams.ts";
export { default as loadData } from "${src}/worker/core/realRosters/loadData.basketball.ts";
export { default as loadStats } from "${src}/worker/core/realRosters/loadStats.basketball.ts";
export { advStats } from "${src}/worker/util/advStats.ts";
export { g, helpers } from "${src}/worker/util/index.ts";
export { resetCache, resetG } from "${src}/test/helpers.ts";
export { DEFAULT_LEVEL } from "${src}/common/budgetLevels.ts";
export { DEFAULT_CONFS, DEFAULT_DIVS, PHASE, RATINGS } from "${src}/common/constants.ts";

// For playing many seasons
export { default as api } from "${src}/worker/api/index.ts";
export { startAutoPlay } from "${src}/worker/core/league/autoPlay.ts";
export { idb } from "${src}/worker/db/index.ts";
export { default as connectMeta } from "${src}/worker/db/connectMeta.ts";
export { getDefaultSettings } from "${src}/worker/views/newLeague.ts";
`;

// What's needed to make ratings for real players in bbgm-rosters
const getRealRatingsCode = (src: string) => `
export * from "${src}/worker/core/GameSim.basketball/shotSelection.ts";
export { PICK_PLAYER_POWERS } from "${src}/worker/core/GameSim.basketball/pickPlayerPowers.ts";
export { getRebounderWeight } from "${src}/worker/core/GameSim.basketball/rebounding.ts";
export { getTurnoverWeights } from "${src}/worker/core/GameSim.basketball/turnovers.ts";
export { getChangeDistribution } from "${src}/worker/core/player/developSeason.basketball.ts";
export { getRawOvr } from "${src}/worker/core/player/ovr.basketball.ts";
export { OVR_TALL } from "${src}/worker/core/player/ovrFormula.basketball.ts";
export { getThreePointImportance } from "${src}/worker/util/getThreePointImportance.ts";
export { COMPOSITE_WEIGHTS } from "${src}/common/constants.ts";
`;

export const bundle = async (
	root: string,
	dir: string,
	{ isOtherBranch }: { isOtherBranch: boolean },
) => {
	const src = JSON.stringify(path.join(root, "src")).slice(1, -1);
	const code =
		getScorecardCode(src) + (isOtherBranch ? "" : getRealRatingsCode(src));

	await build({
		input: ENTRY,
		cwd: root,
		platform: "node",
		output: {
			dir,
			entryFileNames: "zengm.mjs",
			chunkFileNames: "chunk-[hash].mjs",
			format: "es",
			sourcemap: true,
		},
		transform: {
			define: {
				__NODE_ENV: JSON.stringify("test"),
				__SPORT: JSON.stringify("basketball"),
				...jsonUrlsDefine(),
			},
		},
		plugins: [
			{
				name: "scorecard-entry",
				resolveId(id) {
					if (id === ENTRY) {
						return `${id}.ts`;
					}
				},
				load(id) {
					if (id === `${ENTRY}.ts`) {
						return code;
					}
				},
			},
			sportFunctions("test", "basketball"),
		],
		logLevel: "silent",
	});

	return path.join(dir, "zengm.mjs");
};
