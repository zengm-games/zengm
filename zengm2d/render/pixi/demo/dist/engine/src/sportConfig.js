/**
 * Configuration sportive du moteur (spec section 4).
 * Le moteur n'est pas code en dur pour un sport : tout passe par ce contrat.
 */
                           
	                    
	             
	                       
	           
	                   
	                      
	                        
	                     
	                  
	                                  
	                     
	                            
	                         
	                    
	                   
	                  
	                          
  

export const NBA_CONFIG              = {
	sport: "basketball",
	name: "NBA",
	ticksPerSecond: 60,
	dt: 1 / 60,
	numPeriods: 4,
	periodSeconds: 12 * 60,
	overtimeSeconds: 5 * 60,
	maxOvertimes: 10,
	shotClock: 24,
	shotClockOffensiveRebound: 14,
	foulOutLimit: 6,
	teamFoulsForPenalty: 5,
	threePointRadius: 7.24,
	courtLength: 28.65,
	courtWidth: 15.24,
	timeScale: 8,
	numPlayersOnCourt: 5,
};

export const FIBA_CONFIG              = {
	...NBA_CONFIG,
	name: "FIBA",
	periodSeconds: 10 * 60,
	foulOutLimit: 5,
	threePointRadius: 6.75,
	courtLength: 28,
	courtWidth: 15,
};
