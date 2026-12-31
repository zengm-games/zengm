/**
 * API publique du moteur zengm2d.
 */
export {
	MatchSimulation,
	simulateMatch,
	ENGINE_VERSION,
	TUNING,
	overallRating,
	                   
} from "./simulation.js";
export {
	DEFAULT_TIMEOUTS_PER_TEAM,
	TIMEOUT_STAMINA_RECOVERY,
	                     
} from "./coaching.js";
export { NBA_CONFIG, FIBA_CONFIG,                  } from "./sportConfig.js";
export { Rng,               } from "./rng.js";
export {
	EventLog,
	EVENTS_SCHEMA,
	                
	                    
} from "./events.js";
export {
	FEATURE_SCHEMA,
	FEATURE_COUNT,
	ACTION_COUNT,
	ACTIONS,
	buildFeatureVector,
	                    
} from "./features.js";
export {
	NeuralNet,
	                   
	                 
} from "./neuralNet.js";
export { HeuristicPolicy, heuristicPolicy } from "./policy/heuristic.js";
export { NeuralPolicy,                    } from "./policy/neural.js";
export {
	buildNeuralPolicy,
	createPolicy,
	POLICY_SELECTIONS,
	policyIdForSelection,
	resetPolicyCache,
	selectionForPolicyId,
	                     
} from "./policy/selection.js";
export {
	loadNeuralWeights,
	NEURAL_POLICY_ID,
	NEURAL_POLICY_WEIGHTS_PATH,
} from "./policy/weights.js";
             
	               
	            
	           
	           
                            
export { canonicalJson } from "./canonicalJson.js";
export { sha256Hex } from "./sha256.js";
export {
	InsufficientRosterError,
	CorruptedLeagueStateError,
	UnreplayableMatchError,
	ModelUnavailableError,
	Zengm2dError,
} from "./errors.js";
export {
	deriveEngineAttributes,
	ZENGM_RATINGS_ORDER,
	                      
} from "./attributes.js";
export {
	PLAYER_ROLES,
	PLAY_ACTIONS,
	PLAY_PRESETS,
	neutralTeamTactics,
	resolveTeamTactics,
	                
	             
	                
	                 
	                         
} from "./tactics.js";
export { HOOP_X_INSET, RIM_HEIGHT, attackHoop, hopPositions } from "./court.js";
export {
	arrayToPlayerInput,
	leagueToMatchInputs,
	validateLeagueState,
	                       
} from "./adapter.js";
             
	              
	               
	             
	             
	            
	            
	            
	          
	         
	          
	                
                    
export {
	buildBoxScore,
	createEmptyPlayerStats,
	createEmptyTeamStats,
	gameScore,
	                    
} from "./boxscore.js";
