/**
 * Lecture d'un match pour le rendu (spec section 10.2).
 * Deux sources : `RecordedPlayback` (trajectoire enregistree, rejouable) et
 * `LivePlayback` (le moteur avance en direct, mode temps reel).
 */
                                                             
                                                                      
                                                                 
import { lerp } from "./geometry.js";

                                                                     

                         
	             
	                      
	                     
	                 
	               
	               
  

                                 
	                                   
	                         
	                              
	                         
	   
	                                                                             
	                                                                               
	                                                                             
	                                                                  
	   
	                             
	                           
	                                                  
	                                               
	                              
	                                       
 

const interpolateFrames = (
	a                 ,
	b                 ,
	t        ,
)                  => {
	const players = a.players.map((player, index) => {
		const next = b.players[index] ?? player;
		return {
			...player,
			x: lerp(player.x, next.x, t),
			y: lerp(player.y, next.y, t),
			vx: lerp(player.vx, next.vx, t),
			vy: lerp(player.vy, next.vy, t),
			state: t < 0.5 ? player.state : next.state,
		};
	});
	return {
		...a,
		tick: a.tick,
		gameClock: lerp(a.gameClock, b.gameClock, t),
		shotClock: lerp(a.shotClock, b.shotClock, t),
		players,
		ball: {
			x: lerp(a.ball.x, b.ball.x, t),
			y: lerp(a.ball.y, b.ball.y, t),
			z: lerp(a.ball.z, b.ball.z, t),
			holderId: t < 0.5 ? a.ball.holderId : b.ball.holderId,
		},
	};
};

/** Rejeu d'une trajectoire enregistree (decimee ou complete). */
export class RecordedPlayback                           {
	kind                      = "recorded";
	meta           ;
	events              ;
	frames                   ;
	ticks          ;

	constructor(
		frames                   ,
		events              ,
		meta           ,
	) {
		this.frames = frames.slice().sort((a, b) => a.tick - b.tick);
		this.ticks = this.frames.map((f) => f.tick);
		this.events = events;
		this.meta = meta;
	}

	get maxTick()         {
		return this.ticks.length > 0 ? this.ticks[this.ticks.length - 1] : 0;
	}

	get seekMaxTick()         {
		return this.maxTick;
	}

	get finished()          {
		return true;
	}

	/** Index de la derniere frame dont le tick est <= `tick`. */
	        lowerIndex(tick        )         {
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

	frameAtTick(tick        )                         {
		if (this.frames.length === 0) {
			return null;
		}
		return this.frames[this.lowerIndex(tick)];
	}

	sampleAt(tick        )                         {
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

	advanceTo()       {
		// Rien a faire : la trajectoire est deja complete.
	}

	eventsUpTo(tick        )               {
		return this.events.filter((event) => event.tick <= tick);
	}
}

/** Lecture temps reel : le moteur avance a la demande du rendu. */
export class LivePlayback                           {
	kind                      = "live";
	sim                 ;
	meta           ;
	events              ;
	buffer                   ;
	capacity        ;
	started         ;

	constructor(sim                 , meta           , capacity = 60) {
		this.sim = sim;
		this.meta = meta;
		this.events = sim.log.events;
		this.buffer = [];
		this.capacity = capacity;
		this.started = false;
	}

	get maxTick()         {
		return this.finished ? this.sim.tick : Number.MAX_SAFE_INTEGER;
	}

	get seekMaxTick()         {
		// Le bord live : rien n'est simule au-dela, et le tampon ne conserve que
		// `capacity` frames en arriere.
		return this.sim.tick;
	}

	get finished()          {
		return this.sim.finished;
	}

	        push(frame                 )       {
		this.buffer.push(frame);
		if (this.buffer.length > this.capacity) {
			this.buffer.shift();
		}
	}

	advanceTo(tick        )       {
		if (!this.started) {
			this.sim.startGame();
			this.push(this.sim.currentFrame());
			this.started = true;
		}
		const target = Math.floor(tick);
		// On avance tick par tick pour conserver un tampon interpolable.
		const steps = Math.min(1200, Math.max(0, target - this.sim.tick));
		for (let i = 0; i < steps; i++) {
			this.sim.advanceTicks(1);
			this.push(this.sim.currentFrame());
			if (this.sim.finished) {
				break;
			}
		}
	}

	        nearest(tick        )   
		                                
		                             
	  {
		let current                         = null;
		let next                         = null;
		for (const frame of this.buffer) {
			if (frame.tick <= tick) {
				current = frame;
			} else if (!next) {
				next = frame;
			}
		}
		return { current, next };
	}

	frameAtTick(tick        )                         {
		const { current } = this.nearest(Math.floor(tick));
		return (
			current ??
			(this.buffer.length > 0
				? this.buffer[this.buffer.length - 1]
				: this.sim.currentFrame())
		);
	}

	sampleAt(tick        )                         {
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

	eventsUpTo(tick        )               {
		return this.events.filter((event) => event.tick <= tick);
	}
}
