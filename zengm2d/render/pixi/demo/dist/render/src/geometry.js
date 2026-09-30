/**
 * Transformation monde (metres) -> ecran (pixels CSS).
 * Le ratio du terrain est toujours conserve : le rendu ne se desynchronise pas
 * quand la fenetre change de taille (spec section 10.3).
 */
                                                                   

                              
	              
	                
	                
	                    
	                   
  

                        
	                 
	                  
	            
	                     
	                      
  

export const fitCourt = (
	cssWidth        ,
	cssHeight        ,
	cfg             ,
	padding = 26,
)                 => {
	const availableWidth = Math.max(1, cssWidth - padding * 2);
	const availableHeight = Math.max(1, cssHeight - padding * 2);
	const scale = Math.min(availableWidth / cfg.courtLength, availableHeight / cfg.courtWidth);
	return {
		scale,
		offsetX: (cssWidth - cfg.courtLength * scale) / 2,
		offsetY: (cssHeight - cfg.courtWidth * scale) / 2,
		courtLength: cfg.courtLength,
		courtWidth: cfg.courtWidth,
	};
};

export const toScreenX = (t                , x        )         => t.offsetX + x * t.scale;
export const toScreenY = (t                , y        )         => t.offsetY + y * t.scale;

export const toWorld = (t                , sx        , sy        )                           => ({
	x: (sx - t.offsetX) / t.scale,
	y: (sy - t.offsetY) / t.scale,
});

/**
 * Mesure la taille CSS reelle et le ratio de pixels de l'ecran.
 * Le redimensionnement ne reinitialise ni la lecture ni le tick courant :
 * seule la transformation change.
 */
export const measureViewport = (
	element                                                                              ,
	devicePixelRatio = 1,
)           => {
	const cssWidth = Math.max(1, Math.round(element.clientWidth || element.width));
	const cssHeight = Math.max(1, Math.round(element.clientHeight || element.height));
	const dpr = Math.min(3, Math.max(1, devicePixelRatio));
	return {
		cssWidth,
		cssHeight,
		dpr,
		backingWidth: Math.round(cssWidth * dpr),
		backingHeight: Math.round(cssHeight * dpr),
	};
};

/** Interpolation lineaire, utilisee pour lisser la trajectoire entre deux ticks. */
export const lerp = (a        , b        , t        )         => a + (b - a) * t;

export const clamp = (value        , min        , max        )         =>
	value < min ? min : value > max ? max : value;
