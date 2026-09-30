export const COURT_LENGTH = 28.65;
export const COURT_WIDTH = 15.24;

/**
 * Centre du terrain.
 */
export const COURT_CENTER = { x: COURT_LENGTH / 2, y: COURT_WIDTH / 2 };

/**
 * Modele de donnees de la vue tactique.
 *
 * Un `TacticBoard` = positions des joueurs + ballon + dessins + animation +
 * couleurs des equipes. Tout est JSON-serialisable (localStorage) et toute
 * mutation passe par `applyMutation` pour alimenter l'annulation.
 */

                                                                      

                         
	                                                                                                                               
	                                                                                            
	                                                                                                              
	                                                                                        

                            
	                                                                 
	                                                    
	                                          
	              
  

                               
	                      
	                 
	              
  

                          
	             
	                       
	                         
  

                           
	                            
	           
	             
	                  
	                  
	                   
	                                
	                                                                  
	                   
	                                                    
	                                          
	                        
	                           
  

export const START_POSITIONS = ()                                           => {
	// Repere metres : x 0..28.65, y 0..15.24 ; equipe 0 a gauche.
	const positions                                           = {};
	const home = [
		[4.5, 7.6],
		[7.5, 3.4],
		[7.5, 11.8],
		[10.5, 5.6],
		[10.5, 9.6],
	];
	const away = [
		[24.1, 7.6],
		[21.1, 3.4],
		[21.1, 11.8],
		[18.1, 5.6],
		[18.1, 9.6],
	];
	home.forEach(([x, y], i) => (positions[`h${i}`] = { x, y }));
	away.forEach(([x, y], i) => (positions[`a${i}`] = { x, y }));
	return positions;
};

export const createBoard = (name        , teams                           )              => {
	const now = new Date().toISOString();
	return {
		schema: "zengm2d.tactic.v1",
		id: `t_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`,
		name,
		createdAt: now,
		updatedAt: now,
		halfCourt: false,
		teams: teams ?? [
			{ name: "Equipe Verte", primary: "#11725e", secondary: "#f5f1e8" },
			{ name: "Equipe Bleue", primary: "#028aee", secondary: "#f5f1e8" },
		],
		parquetTeam: 0,
		positions: START_POSITIONS(),
		ball: { x: COURT_CENTER.x, y: COURT_CENTER.y, z: 0 },
		drawings: [],
		animation: { steps: [], playing: false, speed: 1 },
	};
};

/** Mutations annulables : chaque entree decrit comment revenir en arriere. */
                      
	                                                                                                                          
	                                                                                                           
	                                                                   
	                                                                               

/** Validation tolerant : rejette proprement un enregistrement corrompu. */
export const validateBoard = (raw         )                                                                  => {
	try {
		const board = raw               ;
		if (!board || typeof board !== "object") {
			return { ok: false, error: "Enregistrement illisible (contenu vide)." };
		}
		if (board.schema !== "zengm2d.tactic.v1") {
			return { ok: false, error: `Schéma inconnu : ${String((board                       ).schema ?? "absent")}. Enregistrement rejeté.` };
		}
		if (!board.id || !board.name) {
			return { ok: false, error: "Enregistrement incomplet (identifiant ou nom manquant)." };
		}
		if (!Array.isArray(board.drawings) || !Array.isArray(board.animation?.steps ?? [])) {
			return { ok: false, error: "Données de dessin ou d'animation corrompues." };
		}
		if (!board.positions || typeof board.positions !== "object") {
			return { ok: false, error: "Positions des joueurs absentes ou corrompues." };
		}
		for (const [key, value] of Object.entries(board.positions)) {
			if (typeof value?.x !== "number" || typeof value?.y !== "number" || !Number.isFinite(value.x) || !Number.isFinite(value.y)) {
				return { ok: false, error: `Position invalide pour le pion ${key}.` };
			}
		}
		for (const team of board.teams ?? []) {
			if (typeof team?.primary !== "string" || !/^#[0-9a-fA-F]{3,6}$/.test(team.primary)) {
				return { ok: false, error: `Couleur d'équipe invalide (${String(team?.primary)}) : repli sur les couleurs par défaut.` };
			}
		}
		return { ok: true, board };
	} catch (error) {
		return { ok: false, error: `Enregistrement corrompu : ${(error         ).message}` };
	}
};

/**bornage des positions au terrain (metres, marge pion 0.5). */
export const clampToCourt = (x        , y        , halfCourt         )                           => {
	const maxX = halfCourt ? COURT_LENGTH / 2 - 0.5 : COURT_LENGTH - 0.5;
	return {
		x: Math.min(Math.max(x, 0.5), maxX),
		y: Math.min(Math.max(y, 0.5), COURT_WIDTH - 0.5),
	};
};


