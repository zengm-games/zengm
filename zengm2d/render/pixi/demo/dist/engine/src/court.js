/**
 * Geometrie du terrain (spec section 3). Unites : metres.
 * Repere : x dans [0, courtLength] (longueur), y dans [0, courtWidth].
 * L'origine est au coin : panier 0 cote x petit, panier 1 cote x grand.
 */
                                                    

export const HOOP_X_INSET = 1.575; // distance du panier au fond
export const RIM_HEIGHT = 3.05;
export const BALL_RADIUS = 0.12;
export const PAINT_WIDTH = 4.9;
export const PAINT_DEPTH = 5.8;
export const FREE_THROW_DEPTH = 4.6;
export const CENTER_CIRCLE_RADIUS = 1.8;
export const MIN_PLAYER_MARGIN = 0.5;

                                            

export const hopPositions = (cfg             )         => [
	{ x: HOOP_X_INSET, y: cfg.courtWidth / 2 },
	{ x: cfg.courtLength - HOOP_X_INSET, y: cfg.courtWidth / 2 },
];

/** Panier attaque par une equipe (change a la mi-temps). */
export const attackHoopIndex = (team       , period        )        => {
	const firstHalf = period <= 2;
	const attacksRight = (team === 0) === firstHalf;
	return attacksRight ? 1 : 0;
};

export const attackHoop = (team       , period        , cfg             )       => {
	return hopPositions(cfg)[attackHoopIndex(team, period)];
};

export const defensiveHoop = (team       , period        , cfg             )       => {
	return hopPositions(cfg)[attackHoopIndex(team, period) === 1 ? 0 : 1];
};

export const distance = (a      , b      )         =>
	Math.hypot(a.x - b.x, a.y - b.y);

export const distanceToHoop = (p      , hoop      )         => distance(p, hoop);

/** Rayon de l'arc a 3 points a la hauteur y (l'arc est circulaire). */
export const isThreePoint = (p      , hoop      , cfg             )          => {
	return distance(p, hoop) > cfg.threePointRadius;
};

/** Position de lancer franc (index 0..2, 0 = premier). */
export const freeThrowSpot = (hoop      , index        )       => {
	const dir = hoop.x < 15 ? 1 : -1; // vers le milieu du terrain
	return {
		x: hoop.x + dir * (FREE_THROW_DEPTH - HOOP_X_INSET) + (index === 0 ? 0 : 0),
		y: hoop.y,
	};
};

export const clampPosition = (x        , y        , cfg             )       => ({
	x: Math.min(Math.max(x, MIN_PLAYER_MARGIN), cfg.courtLength - MIN_PLAYER_MARGIN),
	y: Math.min(Math.max(y, MIN_PLAYER_MARGIN), cfg.courtWidth - MIN_PLAYER_MARGIN),
});

export const isOutOfBounds = (x        , y        , cfg             )          =>
	x < 0 || x > cfg.courtLength || y < 0 || y > cfg.courtWidth;

/** Zone de rebond attendue selon le type de tir (spec section 6.5). */
export const reboundSpot = (
	shotType        ,
	hoop      ,
	shortSide         ,
	cfg             ,
)       => {
	const towardCenter = hoop.x < cfg.courtLength / 2 ? 1 : -1;
	if (shotType === "threePointer") {
		const radius = shortSide ? 4.2 : 6.4;
		return { x: hoop.x + towardCenter * radius * 0.75, y: hoop.y + (shortSide ? -2.6 : 2.6) };
	}
	if (shotType === "atRim" || shotType === "putBack" || shotType === "tipIn") {
		return { x: hoop.x + towardCenter * (shortSide ? 0.9 : 1.5), y: hoop.y + (shortSide ? -0.8 : 0.8) };
	}
	const radius = shortSide ? 3.2 : 5.0;
	return { x: hoop.x + towardCenter * radius * 0.7, y: hoop.y + (shortSide ? -1.8 : 1.8) };
};

/** Emplacements de spacing en attaque pour une equipe (relatifs au panier). */
export const OFFENSE_SPOTS = (hoop      , cfg             )         => {
	const towardCenter = hoop.x < cfg.courtLength / 2 ? 1 : -1;
	return [
		{ x: hoop.x + towardCenter * 1.6, y: hoop.y }, // dunker spot / post
		{ x: hoop.x + towardCenter * (cfg.threePointRadius + 0.4), y: 1.6 }, // corner gauche
		{ x: hoop.x + towardCenter * (cfg.threePointRadius + 0.4), y: cfg.courtWidth - 1.6 }, // corner droit
		{ x: hoop.x + towardCenter * (cfg.threePointRadius + 1.6), y: hoop.y - 4.6 }, // aile gauche
		{ x: hoop.x + towardCenter * (cfg.threePointRadius + 1.6), y: hoop.y + 4.6 }, // aile droite
		{ x: hoop.x + towardCenter * (cfg.threePointRadius + 2.6), y: hoop.y }, // tete de raquette
	];
};
