/**
 * Géométrie du marquage du terrain (basket), en mètres monde — source unique
 * partagée par le renderer Canvas (`courtLayer.ts`) et le renderer PixiJS
 * (`engine2d.ts` / `parquet.ts`).
 *
 * Convention d'angles identique à Canvas/Pixi : 0 rad = +x, angles positifs
 * horaires à l'écran (y vers le bas). L'arc à 3 points bombe TOUJOURS vers le
 * milieu du terrain (côté 0 : passage par 0 rad ; côté 1 : par π rad), et les
 * segments de corner sont parallèles aux touches à 0,91 m du bord (NBA),
 * rejoignant l'arc bien à l'intérieur du terrain.
 */

                         
	               
	              
	                  
	                         
	                   
	                   
	                                                                        
	                        
	                                                
	                            
  

/** Ligne de corner a 3 points : 0,91 m (3 ft) de la touche. */
export const CORNER_THREE_OFFSET = 0.91;
/** Panneau : demi-hauteur (m) et distance arceau <-> panneau. */
export const BACKBOARD_HALF = 0.9;
export const BACKBOARD_GAP = 0.4;
/** Arceau (rayon m). */
export const RIM_RADIUS = 0.23;

                            
	                         
	              
	                                                         
	                   
	                                             
	                   
	                                                                         
	      
		           
		           
		               
		                   
		                 
	  
	                                                                  
	          
		                                          
		                                          
	  
	                
	                                                      
  

/**
 * Marquage d'un panier en metres monde.
 * `side` 0 = panier gauche (bulle vers +x), 1 = panier droit (vers -x).
 */
export const hoopMarkings = (side       , court           )               => {
	const length = court.length;
	const width = court.width;
	const hoopX = side === 0 ? court.hoopInset : length - court.hoopInset;
	const direction = side === 0 ? 1 : -1;
	const cy = width / 2;

	// Intersection arc <-> ligne de corner : x tel que la distance a l'arceau
	// vaut le rayon a 3 points pour y = ±(W/2 - 0.91).
	const cornerOffsetY = width / 2 - CORNER_THREE_OFFSET;
	const radius = court.threePointRadius;
	const dx = Math.sqrt(
		Math.max(0, radius * radius - cornerOffsetY * cornerOffsetY),
	);
	const arcEndX = hoopX + direction * dx;
	// Angle de l'extremite d'arc par rapport au centre.
	// Angle de l'extremite d'arc, mesure du cote du milieu de terrain : toujours
	// aigu (dx > 0). Avec `direction * dx`, atan2 rend l'obtus cote droit et la
	// construction π ∓ ci-dessous bascule sur l'arc majeur, qui ressort hors fond.
	const endAngle = Math.atan2(cornerOffsetY, dx);

	// Cote 0 : l'arc balaye de -endAngle a +endAngle (passe par 0 rad = milieu).
	// Cote 1 : de pi - endAngle a pi + endAngle (passe par pi rad = milieu).
	const startAngle = side === 0 ? -endAngle : Math.PI - endAngle;
	const sweepEnd = side === 0 ? endAngle : Math.PI + endAngle;

	const freeThrowDepth = court.freeThrowDepth ?? 4.6;
	const freeThrowX = side === 0 ? freeThrowDepth : length - freeThrowDepth;

	return {
		hoopX,
		backboardX: hoopX - direction * BACKBOARD_GAP,
		freeThrowX,
		arc: {
			cx: hoopX,
			cy,
			radius,
			startAngle,
			endAngle: sweepEnd,
		},
		corners: [
			{ fromX: side === 0 ? 0 : length, toX: arcEndX, y: cy - cornerOffsetY },
			{ fromX: side === 0 ? 0 : length, toX: arcEndX, y: cy + cornerOffsetY },
		],
		paint: {
			x: side === 0 ? 0 : length - court.paintDepth,
			y: cy - court.paintWidth / 2,
			w: court.paintDepth,
			h: court.paintWidth,
		},
	};
};
