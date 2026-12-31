import {
	realPlayerPhotosSchema,
	realTeamInfoSchema,
	type Conditions,
} from "../../../../common/types.ts";
import { idb } from "../../../db/index.ts";
import logEvent from "../../../util/logEvent.ts";
import { defaultRealTeamInfo } from "../../../../common/nbaTeams.ts";

const getRealTeamPlayerData = async (
	{
		fileHasPlayers,
		fileHasTeams,
	}: {
		fileHasPlayers: boolean;
		fileHasTeams: boolean;
	},
	conditions: Conditions | undefined,
) => {
	let realPlayerPhotos;
	let realTeamInfo;
	if (fileHasPlayers || fileHasTeams) {
		const attributesStore = (await idb.meta.transaction("attributes")).store;
		if (fileHasPlayers) {
			const raw = await attributesStore.get("realPlayerPhotos");
			if (raw !== undefined) {
				const result = realPlayerPhotosSchema.safeParse(raw);
				if (result.success) {
					realPlayerPhotos = result.data;
				} else {
					console.error(result.error);
					logEvent(
						{
							type: "error",
							text: "Invalid real player photos data ignored.",
							saveToDb: false,
						},
						conditions,
					);
				}
			}
		}
		if (fileHasTeams) {
			const raw = await attributesStore.get("realTeamInfo");
			if (raw !== undefined) {
				const result = realTeamInfoSchema.safeParse(raw);
				if (result.success) {
					realTeamInfo = result.data;
				} else {
					console.error(result.error);
					logEvent(
						{
							type: "error",
							text: "Invalid real team info data ignored.",
							saveToDb: false,
						},
						conditions,
					);
				}
			} else {
				// Aucun realTeamInfo personnalise : appliquer les noms, couleurs
				// et logos NBA 2026-27 par defaut.
				realTeamInfo = defaultRealTeamInfo;
			}
		}
	}

	return {
		realPlayerPhotos,
		realTeamInfo,
	};
};

export default getRealTeamPlayerData;
