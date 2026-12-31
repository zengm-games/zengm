/**
 * API publique du moteur zengm2d.
 */
export {
	MatchSimulation,
	simulateMatch,
	ENGINE_VERSION,
	TUNING,
	overallRating,
	type MatchSnapshot,
} from "./simulation.ts";
export {
	DEFAULT_TIMEOUTS_PER_TEAM,
	TIMEOUT_STAMINA_RECOVERY,
	type CoachingCommand,
} from "./coaching.ts";
export { NBA_CONFIG, FIBA_CONFIG, type SportConfig } from "./sportConfig.ts";
export { Rng, type RngState } from "./rng.ts";
export {
	EventLog,
	EVENTS_SCHEMA,
	type MatchEvent,
	type MatchEventType,
} from "./events.ts";
export {
	FEATURE_SCHEMA,
	FEATURE_COUNT,
	ACTION_COUNT,
	ACTIONS,
	buildFeatureVector,
	type FeatureContext,
} from "./features.ts";
export {
	NeuralNet,
	type NeuralNetJson,
	type NeuralLayer,
} from "./neuralNet.ts";
export { HeuristicPolicy, heuristicPolicy } from "./policy/heuristic.ts";
export { NeuralPolicy, type PolicyForward } from "./policy/neural.ts";
export {
	buildNeuralPolicy,
	createPolicy,
	POLICY_SELECTIONS,
	policyIdForSelection,
	resetPolicyCache,
	selectionForPolicyId,
	type PolicySelection,
} from "./policy/selection.ts";
export {
	loadNeuralWeights,
	NEURAL_POLICY_ID,
	NEURAL_POLICY_WEIGHTS_PATH,
} from "./policy/weights.ts";
export type {
	ActionDecision,
	MatchPolicy,
	MoveIntent,
	PolicyView,
} from "./policy/policy.ts";
export { canonicalJson } from "./canonicalJson.ts";
export { sha256Hex } from "./sha256.ts";
export {
	InsufficientRosterError,
	CorruptedLeagueStateError,
	UnreplayableMatchError,
	ModelUnavailableError,
	Zengm2dError,
} from "./errors.ts";
export {
	deriveEngineAttributes,
	ZENGM_RATINGS_ORDER,
	type EngineAttributes,
} from "./attributes.ts";
export {
	PLAYER_ROLES,
	PLAY_ACTIONS,
	PLAY_PRESETS,
	neutralTeamTactics,
	resolveTeamTactics,
	type PlayAction,
	type PlaySet,
	type PlayerRole,
	type TeamTactics,
	type ResolvedTeamTactics,
} from "./tactics.ts";
export { HOOP_X_INSET, RIM_HEIGHT, attackHoop, hopPositions } from "./court.ts";
export {
	arrayToPlayerInput,
	leagueToMatchInputs,
	validateLeagueState,
	type AdapterLeagueLike,
} from "./adapter.ts";
export type {
	AdvancedStats,
	BoxScorePlayer,
	BoxScoreTeam,
	MatchOptions,
	MatchResult,
	PlayerInput,
	PlayerStats,
	TeamInput,
	TeamSide,
	TeamStats,
	TrajectoryFrame,
} from "./types.ts";
export {
	buildBoxScore,
	createEmptyPlayerStats,
	createEmptyTeamStats,
	gameScore,
	type BoxScoreExtras,
} from "./boxscore.ts";
