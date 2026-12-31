/**
 * Sauvegarde locale d'un match en direct interrompu (« Sauvegarder pour plus
 * tard »). Le worker a deja simule et enregistre le resultat du match ; ce
 * qu'on conserve ici, c'est la lecture : le box score initial, les evenements
 * play-by-play et le descripteur de rejeu 2D, plus la progression (nombre
 * d'evenements consommes, tick moteur, rythme).
 *
 * Une seule sauvegarde par ligue (cle localStorage indexee par lid). Le
 * stockage est volontairement cote UI : le worker n'a pas acces au
 * localStorage et le rejeu se reconstruit entierement a partir du payload.
 */
export type SavedLiveGamePayload = {
	initialBoxScore: any;
	events: any[];
	zengm2d?: any;
	confetti?: boolean;
	otl?: boolean;
	quarterLength?: number;
};

export type SavedLiveGame = {
	version: 1;
	savedAt: number;
	lid: number;
	gid: number;
	summary: string;
	payload: SavedLiveGamePayload;
	/** Nombre d'evenements de `payload.events` deja consommes. */
	consumedEvents: number;
	playIndex: number;
	/** Dernier tick moteur du play-by-play (visionneuse 2D). */
	tick: number;
	pace: number | null;
};

export const liveGameSaveKey = (lid: number): string =>
	`zengm2d:liveGameSaved:${lid}`;

/** Identifiant de la ligue depuis l'URL (/l/:lid/...), sinon 0. */
export const getLidFromPath = (): number => {
	if (typeof window === "undefined") {
		return 0;
	}
	const match = /^\/l\/(\d+)/.exec(window.location.pathname);
	if (match) {
		const lid = Number.parseInt(match[1]!, 10);
		if (Number.isFinite(lid)) {
			return lid;
		}
	}
	return 0;
};

export const saveLiveGame = (
	lid: number,
	snapshot: Omit<SavedLiveGame, "version" | "savedAt" | "lid">,
): boolean => {
	if (typeof window === "undefined" || !window.localStorage) {
		return false;
	}
	const full: SavedLiveGame = {
		version: 1,
		savedAt: Date.now(),
		lid,
		...snapshot,
	};
	try {
		window.localStorage.setItem(liveGameSaveKey(lid), JSON.stringify(full));
		return true;
	} catch {
		return false;
	}
};

export const loadSavedLiveGame = (lid: number): SavedLiveGame | null => {
	if (typeof window === "undefined" || !window.localStorage) {
		return null;
	}
	try {
		const raw = window.localStorage.getItem(liveGameSaveKey(lid));
		if (!raw) {
			return null;
		}
		const parsed = JSON.parse(raw) as Partial<SavedLiveGame>;
		if (
			parsed?.version !== 1 ||
			!parsed.payload ||
			!Array.isArray(parsed.payload.events) ||
			typeof parsed.consumedEvents !== "number" ||
			!Number.isFinite(parsed.consumedEvents)
		) {
			// Format inconnu / corrompu : on nettoie pour ne pas bloquer l'entree.
			window.localStorage.removeItem(liveGameSaveKey(lid));
			return null;
		}
		return parsed as SavedLiveGame;
	} catch {
		return null;
	}
};

export const clearSavedLiveGame = (lid: number): void => {
	if (typeof window === "undefined" || !window.localStorage) {
		return;
	}
	try {
		window.localStorage.removeItem(liveGameSaveKey(lid));
	} catch {
		// ignore
	}
};
