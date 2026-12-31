/**
 * Commentaire broadcast anglais pour la banniere du renderer PixiJS.
 *
 * Module pur (aucun import pixi) : testable headless. Les evenements trop
 * frequents (passes, dribbles) renvoient une chaine vide : ils ne polluent
 * pas la banniere.
 */
import type { MatchEvent } from "../../engine/src/events.ts";

export type PlayerNames = Map<number, string>;

/** Libelle de periode anglais : Q1..Q4 puis OT1, OT2... */
export const periodLabelEn = (period: number): string =>
	period <= 4 ? `Q${period}` : `OT${period - 4}`;

const nameOf = (event: MatchEvent, names: PlayerNames): string => {
	if (event.playerId === undefined) {
		return "";
	}
	return names.get(event.playerId) ?? `#${event.playerId}`;
};

/** Libelle court d'un evenement moteur, en anglais ; "" si non commentable. */
export const commentaryLabel = (
	event: MatchEvent,
	names: PlayerNames,
): string => {
	const data = (event.data ?? {}) as Record<string, unknown>;
	const who = nameOf(event, names).toUpperCase();
	switch (event.type) {
		case "MAKE":
			if (data.shotType === "ft") {
				return `${who} MAKES THE FREE THROW`;
			}
			return data.value === 3
				? `${who} MAKES THE 3PT SHOT`
				: `${who} MAKES THE SHOT`;
		case "MISS":
			return `${who} MISSES THE SHOT`;
		case "BLOCK":
			return `${who} BLOCKS THE SHOT`;
		case "REBOUND":
			return data.offensive === true
				? `${who} WITH THE OFFENSIVE REBOUND`
				: `${who} GRABS THE REBOUND`;
		case "STEAL":
			return `${who} STEALS THE BALL`;
		case "TURNOVER":
			return `${who} TURNS IT OVER`;
		case "FOUL":
			return `FOUL (${String(data.kind ?? "")}) ON ${who}`;
		case "FREE_THROW":
			return data.made === true
				? `${who} MAKES THE FREE THROW`
				: `${who} MISSES THE FREE THROW`;
		case "TIMEOUT":
			return "TIMEOUT";
		case "INJURY":
			return `${who} GETS INJURED`;
		case "SUBSTITUTION":
			return "SUBSTITUTION";
		case "PERIOD_START":
			return `START OF ${periodLabelEn(Number(data.period ?? event.period))}`;
		case "OVERTIME_START":
			return "START OF OVERTIME";
		case "PERIOD_END":
			return "END OF PERIOD";
		case "TIP_OFF":
			return "TIP OFF";
		case "OUT_OF_BOUNDS":
			return "OUT OF BOUNDS";
		case "VIOLATION":
			return "VIOLATION";
		case "FINAL":
			return "FINAL";
		default:
			// SHOT, PASS, INBOUND, DRIBBLE_MOVE, SCREEN_SET, POLICY_FALLBACK...
			return "";
	}
};
