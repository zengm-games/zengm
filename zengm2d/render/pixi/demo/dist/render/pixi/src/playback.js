/** Source de lecture : trajectoire enregistree, interpolation entre frames. */
                                                     

export const lerp = (a        , b        , t        )         =>
	a + (b - a) * t;

const interpolatePlayers = (
	a                 ,
	b                 ,
	t        ,
)                             => {
	const aByPid = new Map(a.players.map((p) => [p.pid, p]));
	const bByPid = new Map(b.players.map((p) => [p.pid, p]));
	const roster = (t < 0.5 ? a : b).players;
	const players                             = [];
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
			players.push({ ...(pa ?? pb)  });
		}
	}
	return players;
};

export const interpolate = (
	a                 ,
	b                 ,
	t        ,
)                  => {
	const reference = t < 0.5 ? a : b;
	return {
		...reference,
		tick: lerp(a.tick, b.tick, t),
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

export class RecordedSource {
	frames                   ;
	ticks          ;

	constructor(frames                   ) {
		this.frames = [];
		this.ticks = [];
		this.setFrames(frames);
	}

	/** Remplace la trajectoire (selecteur de politique de la demo). */
	setFrames(frames                   )       {
		this.frames = frames.slice().sort((a, b) => a.tick - b.tick);
		this.ticks = this.frames.map((frame) => frame.tick);
	}

	get maxTick()         {
		return this.ticks.length > 0 ? this.ticks[this.ticks.length - 1] : 0;
	}

	sample(tick        )                         {
		if (this.frames.length === 0) {
			return null;
		}
		const clamped = Math.max(0, Math.min(this.maxTick, tick));
		let low = 0;
		let high = this.ticks.length - 1;
		let index = 0;
		while (low <= high) {
			const mid = (low + high) >> 1;
			if (this.ticks[mid] <= clamped) {
				index = mid;
				low = mid + 1;
			} else {
				high = mid - 1;
			}
		}
		const current = this.frames[index];
		const next = this.frames[index + 1];
		if (!next || next.tick === current.tick) {
			return current;
		}
		return interpolate(
			current,
			next,
			(clamped - current.tick) / (next.tick - current.tick),
		);
	}
}
