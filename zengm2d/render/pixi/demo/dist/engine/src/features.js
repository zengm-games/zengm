/**
 * Features du modele (spec section 12.2) — `zengm2d.feature-schema.v1`.
 * L'ordre est fige : toute evolution doit changer la version du schema.
 */
                                                        
                                       
                                                    
                                           

export const FEATURE_SCHEMA = "zengm2d.feature-schema.v2";
export const PLAYER_FEATURE_COUNT = 12;
export const CONTEXT_FEATURE_COUNT = 14;
export const FEATURE_COUNT = 10 * PLAYER_FEATURE_COUNT + CONTEXT_FEATURE_COUNT; // 134

export const ACTIONS = [
	"HOLD",
	"DRIBBLE_TO",
	"PASS",
	"SHOOT_AT_RIM",
	"SHOOT_LOW_POST",
	"SHOOT_MID_RANGE",
	"SHOOT_THREE",
	"SCREEN",
	"CUT",
	"SPOT_UP",
];

export const ACTION_COUNT = ACTIONS.length;

                             
	            
	               
	          
	          
	           
	           
	                        
  

                              
	                                                                     
	                         
	                                                                   
	           
	                   
	                  
	               
	                       
	                  
	                     
	                         
	                        
	                                                        
	                           
	                                                                 
	                       
	                 
  

const clamp01 = (v        )         => (v < 0 ? 0 : v > 1 ? 1 : v);
const clamp11 = (v        )         => (v < -1 ? -1 : v > 1 ? 1 : v);

/**
 * Normalisation : toutes les valeurs sont ramenees dans [-1, 1] ou [0, 1] pour
 * que l'entrainement soit stable sans couche de normalisation supplementaire.
 */
export const buildFeatureVector = (ctx                )           => {
	const out           = [];
	const len = Math.max(1, ctx.cfg.courtLength);

	for (let i = 0; i < 10; i++) {
		const p = ctx.players[i];
		const dx = (p.x - ctx.ball.x) / len;
		const dy = (p.y - ctx.ball.y) / ctx.cfg.courtWidth;
		const distToBall = Math.hypot(p.x - ctx.ball.x, p.y - ctx.ball.y) / 30;
		const distToHoop = Math.hypot(p.x - ctx.hoop.x, p.y - ctx.hoop.y) / 30;
		out.push(
			clamp11(dx),
			clamp11(dy),
			clamp01(distToBall),
			clamp01(distToHoop),
			clamp11(p.vx / 10),
			clamp11(p.vy / 10),
			p.attrs.speed / 100,
			(p.attrs.midShooting + p.attrs.threeShooting) / 200,
			p.attrs.passing / 100,
			p.attrs.defense / 100,
			p.attrs.rebounding / 100,
			p.attrs.endurance / 100,
		);
	}

	out.push(
		clamp01(ctx.shotClock / 24),
		clamp01(ctx.period / 4),
		clamp01(ctx.clockRemaining / ctx.cfg.periodSeconds),
		clamp11(ctx.scoreDiff / 20),
		ctx.possession === 0 ? 0 : 1,
		clamp01(ctx.defendersInPaint / 5),
		clamp01(
			Math.min(
				...ctx.players
					.filter((p) => p.team !== ctx.possession)
					.map((p) => Math.hypot(p.x - ctx.ball.x, p.y - ctx.ball.y)),
			) / 5,
		),
		clamp01(ctx.openShotQuality),
		clamp01(ctx.ball.x / ctx.cfg.courtLength),
		clamp01(ctx.ball.y / ctx.cfg.courtWidth),
		clamp01(ctx.ball.z / 3.05),
		clamp01(Math.hypot(ctx.ball.x - ctx.hoop.x, ctx.ball.y - ctx.hoop.y) / 10),
		// v2 : le rythme devient un signal d'entree du modele (spec J7).
		// Contextes sans plan de possession (poses speciales) : valeur neutre 0.
		clamp01((ctx.possessionElapsed ?? 0) / 24),
		clamp01((ctx.plannedShotAt ?? 0) / 24),
	);

	return out;
};
