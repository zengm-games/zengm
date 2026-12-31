import { useEffect, useState } from "react";
import { helpers } from "../../util/helpers.ts";
import { realtimeUpdate } from "../../util/realtimeUpdate.ts";
import {
	clearSavedLiveGame,
	getLidFromPath,
	liveGameSaveKey,
	loadSavedLiveGame,
	type SavedLiveGame,
} from "../../util/liveGameSaved.ts";

/**
 * Bandeau « match en direct sauvegardé » affiché sur les pages d'accueil /
 * calendrier : une lecture mise de côté reste ainsi retrouvable après avoir
 * quitté le module immersif.
 */
export const SavedLiveGameBanner = () => {
	const lid = getLidFromPath();
	const [saved, setSaved] = useState<SavedLiveGame | null>(() =>
		loadSavedLiveGame(lid),
	);

	useEffect(() => {
		const refresh = () => setSaved(loadSavedLiveGame(lid));
		refresh();
		const onStorage = (event: StorageEvent) => {
			if (event.key === liveGameSaveKey(lid)) {
				refresh();
			}
		};
		window.addEventListener("storage", onStorage);
		return () => window.removeEventListener("storage", onStorage);
	}, [lid]);

	if (!saved) {
		return null;
	}

	return (
		<div className="live-saved-banner" role="status">
			<div className="live-saved-info">
				<span className="live-saved-tag">Match sauvegardé</span>
				<span className="live-saved-summary">{saved.summary}</span>
			</div>
			<div className="live-saved-actions">
				<button
					type="button"
					className="live-saved-resume"
					onClick={() => {
						void realtimeUpdate([], helpers.leagueUrl(["live_game", "saved"]));
					}}
				>
					Reprendre le direct
				</button>
				<button
					type="button"
					className="live-saved-discard"
					onClick={() => {
						clearSavedLiveGame(lid);
						setSaved(null);
					}}
				>
					Supprimer
				</button>
			</div>
		</div>
	);
};

export default SavedLiveGameBanner;
