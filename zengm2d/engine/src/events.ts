/**
 * Schema d'evenements `zengm2d.events.v1` (spec section 8).
 * Les evenements sont plats, serialisables, et `seq` est strictement croissant.
 */
import type { TeamSide } from "./types.ts";

export const EVENTS_SCHEMA = "zengm2d.events.v1";

export type MatchEventType =
	| "PERIOD_START"
	| "TIP_OFF"
	| "INBOUND"
	| "PASS"
	| "DRIBBLE_MOVE"
	| "SCREEN_SET"
	| "SHOT"
	| "MAKE"
	| "MISS"
	| "BLOCK"
	| "REBOUND"
	| "STEAL"
	| "TURNOVER"
	| "FOUL"
	| "FREE_THROW"
	| "SUBSTITUTION"
	| "TIMEOUT"
	| "INJURY"
	| "OUT_OF_BOUNDS"
	| "VIOLATION"
	| "PERIOD_END"
	| "OVERTIME_START"
	| "POLICY_FALLBACK"
	| "FINAL";

export type MatchEvent = {
	schema: typeof EVENTS_SCHEMA;
	seq: number;
	tick: number;
	clock: number;
	period: number;
	type: MatchEventType;
	team: TeamSide | null;
	playerId?: number;
	targetId?: number;
	pos?: [number, number, number];
	data?: Record<string, unknown>;
};

/** Fabrique d'evenements : garantit le schema et l'ordre. */
export class EventLog {
	events: MatchEvent[];
	seq: number;

	constructor() {
		this.events = [];
		this.seq = 0;
	}

	emit(event: Omit<MatchEvent, "schema" | "seq">): MatchEvent {
		const full: MatchEvent = {
			schema: EVENTS_SCHEMA,
			seq: this.seq++,
			...event,
		};
		this.events.push(full);
		return full;
	}

	count(type: MatchEventType): number {
		let total = 0;
		for (const e of this.events) {
			if (e.type === type) {
				total++;
			}
		}
		return total;
	}

	lastOf(type: MatchEventType): MatchEvent | undefined {
		for (let i = this.events.length - 1; i >= 0; i--) {
			if (this.events[i].type === type) {
				return this.events[i];
			}
		}
		return undefined;
	}
}
