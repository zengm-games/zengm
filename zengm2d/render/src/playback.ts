/**
 * Lecture d'un match pour le rendu (spec section 10.2).
 * Deux sources : `RecordedPlayback` (trajectoire enregistree, rejouable) et
 * `LivePlayback` (le moteur avance en direct, mode temps reel).
 */
import type { MatchEvent } from "../../engine/src/events.ts";
import type { MatchSimulation } from "../../engine/src/simulation.ts";
import type {
	TrajectoryFrame,
	TrajectoryPlayer,
} from "../../engine/src/types.ts";
import { lerp } from "./geometry.ts";

export type TeamMeta = { tid: number; abbrev: string; name: string };

export type MatchMeta = {
	seed: string;
	engineVersion: string;
	modelVersion: string;
	policyId: string;
	home: TeamMeta;
	away: TeamMeta;
};

export interface PlaybackSource {
	readonly kind: "recorded" | "live";
	readonly meta: MatchMeta;
	readonly events: MatchEvent[];
	readonly maxTick: number;
	/**
	 * Dernier tick que la source peut reellement rendre : le domaine d'une barre
	 * de position. En live, `maxTick` vaut Number.MAX_SAFE_INTEGER parce que c'est
	 * le rendu qui fait avancer le moteur ; s'en servir comme borne de seek fait
	 * courir toute la fin du match au moteur (1 200 ticks par frame).
	 */
	readonly seekMaxTick: number;
	readonly finished: boolean;
	frameAtTick(tick: number): TrajectoryFrame | null;
	sampleAt(tick: number): TrajectoryFrame | null;
	advanceTo(tick: number): void;
	eventsUpTo(tick: number): MatchEvent[];
}

/**
 * Interpole deux frames par identifiant de joueur, jamais par position dans le
 * tableau. Les listes de joueurs sur le terrain dependent des remplacements :
 * apparier par index faisait sauter un remplacant sur la position de son
 * coequipier sorti pendant une fraction de frame (teleportation visible).
 */
const interpolatePlayers = (
	a: TrajectoryFrame,
	b: TrajectoryFrame,
	t: number,
): TrajectoryPlayer[] => {
	const aByPid = new Map(a.players.map((p) => [p.pid, p]));
	const bByPid = new Map(b.players.map((p) => [p.pid, p]));
	// Le roster affiche est celui de la frame la plus proche : un remplacant
	// apparait a sa position reelle (et non interpole depuis le sortant).
	const roster = (t < 0.5 ? a : b).players;
	const players: TrajectoryPlayer[] = [];
	for (const reference of roster) {
		const pa = aByPid.get(reference.pid);
		const pb = bByPid.get(reference.pid);
		if (pa && pb) {
			players.push({
				...reference,
				x: lerp(pa.x, pb.x, t),
				y: lerp(pa.y, pb.y, t),
				vx: lerp(pa.vx, pb.vx, t),
				vy: lerp(pa.vy, pb.vy, t),
			});
		} else if (pa ?? pb) {
			players.push({ ...(pa ?? pb)! });
		}
	}
	return players;
};

const interpolateFrames = (
	a: TrajectoryFrame,
	b: TrajectoryFrame,
	t: number,
): TrajectoryFrame => {
	const reference = t < 0.5 ? a : b;
	return {
		...reference,
		tick: a.tick,
		gameClock: lerp(a.gameClock, b.gameClock, t),
		shotClock: lerp(a.shotClock, b.shotClock, t),
		players: interpolatePlayers(a, b, t),
		ball: {
			x: lerp(a.ball.x, b.ball.x, t),
			y: lerp(a.ball.y, b.ball.y, t),
			z: lerp(a.ball.z, b.ball.z, t),
			holderId: t < 0.5 ? a.ball.holderId : b.ball.holderId,
		},
	};
};

/** Rejeu d'une trajectoire enregistree (decimee ou complete). */
export class RecordedPlayback implements PlaybackSource {
	kind: "recorded" | "live" = "recorded";
	meta: MatchMeta;
	events: MatchEvent[];
	frames: TrajectoryFrame[];
	ticks: number[];

	constructor(
		frames: TrajectoryFrame[],
		events: MatchEvent[],
		meta: MatchMeta,
	) {
		this.frames = frames.slice().sort((a, b) => a.tick - b.tick);
		this.ticks = this.frames.map((f) => f.tick);
		this.events = events;
		this.meta = meta;
	}

	get maxTick(): number {
		return this.ticks.length > 0 ? this.ticks[this.ticks.length - 1] : 0;
	}

	get seekMaxTick(): number {
		return this.maxTick;
	}

	get finished(): boolean {
		return true;
	}

	/** Index de la derniere frame dont le tick est <= `tick`. */
	private lowerIndex(tick: number): number {
		let low = 0;
		let high = this.ticks.length - 1;
		let result = 0;
		while (low <= high) {
			const mid = (low + high) >> 1;
			if (this.ticks[mid] <= tick) {
				result = mid;
				low = mid + 1;
			} else {
				high = mid - 1;
			}
		}
		return result;
	}

	frameAtTick(tick: number): TrajectoryFrame | null {
		if (this.frames.length === 0) {
			return null;
		}
		return this.frames[this.lowerIndex(tick)];
	}

	sampleAt(tick: number): TrajectoryFrame | null {
		if (this.frames.length === 0) {
			return null;
		}
		const clamped = Math.max(0, Math.min(this.maxTick, tick));
		const index = this.lowerIndex(clamped);
		const current = this.frames[index];
		const next = this.frames[index + 1];
		if (!next || next.tick === current.tick) {
			return current;
		}
		const ratio = (clamped - current.tick) / (next.tick - current.tick);
		return interpolateFrames(current, next, ratio);
	}

	advanceTo(): void {
		// Rien a faire : la trajectoire est deja complete.
	}

	eventsUpTo(tick: number): MatchEvent[] {
		return this.events.filter((event) => event.tick <= tick);
	}
}

/** Lecture temps reel : le moteur avance a la demande du rendu. */
export class LivePlayback implements PlaybackSource {
	kind: "recorded" | "live" = "live";
	sim: MatchSimulation;
	meta: MatchMeta;
	events: MatchEvent[];
	buffer: TrajectoryFrame[];
	capacity: number;
	started: boolean;

	constructor(sim: MatchSimulation, meta: MatchMeta, capacity = 60) {
		this.sim = sim;
		this.meta = meta;
		this.events = sim.log.events;
		this.buffer = [];
		this.capacity = capacity;
		this.started = false;
	}

	get maxTick(): number {
		return this.finished ? this.sim.tick : Number.MAX_SAFE_INTEGER;
	}

	get seekMaxTick(): number {
		// Le bord live : rien n'est simule au-dela, et le tampon ne conserve que
		// `capacity` frames en arriere.
		return this.sim.tick;
	}

	get finished(): boolean {
		return this.sim.finished;
	}

	private push(frame: TrajectoryFrame): void {
		this.buffer.push(frame);
		if (this.buffer.length > this.capacity) {
			this.buffer.shift();
		}
	}

	advanceTo(tick: number): void {
		if (!this.started) {
			this.sim.startGame();
			this.push(this.sim.currentFrame());
			this.started = true;
		}
		const target = Math.floor(tick);
		// On avance tick par tick pour conserver un tampon interpolable. Pas de
		// plafond arbitraire : une reprise de sauvegarde ou un seek doit atteindre
		// le tick demande en une passe (l'ancien plafond de 1200 ticks/frame
		// affichait des bonds de 20 s de jeu pendant plusieurs images).
		const steps = Math.max(0, target - this.sim.tick);
		for (let i = 0; i < steps; i++) {
			this.sim.advanceTicks(1);
			this.push(this.sim.currentFrame());
			if (this.sim.finished) {
				break;
			}
		}
	}

	private nearest(tick: number): {
		current: TrajectoryFrame | null;
		next: TrajectoryFrame | null;
	} {
		let current: TrajectoryFrame | null = null;
		let next: TrajectoryFrame | null = null;
		for (const frame of this.buffer) {
			if (frame.tick <= tick) {
				current = frame;
			} else if (!next) {
				next = frame;
			}
		}
		return { current, next };
	}

	frameAtTick(tick: number): TrajectoryFrame | null {
		const { current } = this.nearest(Math.floor(tick));
		return (
			current ??
			(this.buffer.length > 0
				? this.buffer[this.buffer.length - 1]
				: this.sim.currentFrame())
		);
	}

	sampleAt(tick: number): TrajectoryFrame | null {
		const { current, next } = this.nearest(tick);
		if (!current) {
			return next ?? this.sim.currentFrame();
		}
		if (!next) {
			return current;
		}
		const ratio =
			(tick - current.tick) / Math.max(1e-6, next.tick - current.tick);
		return interpolateFrames(current, next, Math.max(0, Math.min(1, ratio)));
	}

	eventsUpTo(tick: number): MatchEvent[] {
		return this.events.filter((event) => event.tick <= tick);
	}
}
