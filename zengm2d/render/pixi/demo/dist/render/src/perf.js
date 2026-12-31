/** Mesure de performance du rendu (spec section 15). */
export class PerfMeter {
	capacity        ;
	samples          ;
	index        ;
	frames        ;
	startedAt        ;
	lastTick        ;
	totalFrameMs        ;

	constructor(capacity = 240) {
		this.capacity = capacity;
		this.samples = new Array(capacity).fill(0);
		this.index = 0;
		this.frames = 0;
		this.startedAt = 0;
		this.lastTick = -1;
		this.totalFrameMs = 0;
	}

	reset(nowMs        )       {
		this.samples.fill(0);
		this.index = 0;
		this.frames = 0;
		this.startedAt = nowMs;
		this.totalFrameMs = 0;
	}

	push(frameMs        )       {
		this.samples[this.index % this.capacity] = frameMs;
		this.index++;
		this.frames++;
		this.totalFrameMs += frameMs;
	}

	/** Percentile (0..1) sur la fenetre glissante. */
	percentile(p        )         {
		const values = this.samples
			.slice(0, Math.min(this.frames, this.capacity))
			.filter((v) => v > 0)
			.sort((a, b) => a - b);
		if (values.length === 0) {
			return 0;
		}
		const position = Math.min(values.length - 1, Math.max(0, Math.round(p * (values.length - 1))));
		return values[position];
	}

	stats()   
		               
		                   
		                   
		                   
		            
		                       
		                     
	  {
		const windowCount = Math.min(this.frames, this.capacity);
		const windowValues = this.samples.slice(0, windowCount).filter((v) => v > 0);
		const avgFrameMs =
			windowValues.length > 0 ? windowValues.reduce((a, b) => a + b, 0) / windowValues.length : 0;
		const p50 = this.percentile(0.5);
		const p95 = this.percentile(0.95);
		return {
			frames: this.frames,
			avgFrameMs: Math.round(avgFrameMs * 1000) / 1000,
			p50FrameMs: Math.round(p50 * 1000) / 1000,
			p95FrameMs: Math.round(p95 * 1000) / 1000,
			fps: p50 > 0 ? Math.round((1000 / p50) * 10) / 10 : 0,
			fpsFromAverage: avgFrameMs > 0 ? Math.round((1000 / avgFrameMs) * 10) / 10 : 0,
			worstFrameMs: windowValues.length > 0 ? Math.round(Math.max(...windowValues) * 1000) / 1000 : 0,
		};
	}
}
