/**
 * Chargement paresseux des poids des politiques neuronales.
 *
 * Pourquoi paresseux : les poids pesent ~0,6 Mo chacun ; le bundle n'embarque
 * que le code de la politique, et les poids arrivent dans des chunks separes,
 * importes seulement quand un match utilise le modele concerne.
 */
                                                     

/** Identifiant de politique utilise par les matchs simules en mode neural. */
export const NEURAL_POLICY_ID = "neural-policy-v1";
/** Variante RL (entrainee par renforcement dense) : id distinct pour le rejeu. */
export const NEURAL_RL_POLICY_ID = "neural-rl-v1";

/**
 * Chemin du modele embarque, pour la documentation et les outils. La source de
 * verite est l'import dynamique de `loadNeuralWeights` (une seule ligne a
 * changer pour changer de version de modele). policy-v4 = schema v3 (actions
 * PASS_TO_0..3, feature stamina) : les poids v3 (schema v2) sont refuses par la
 * garde de `selection.ts`.
 */
export const NEURAL_POLICY_WEIGHTS_PATH =
	"zengm2d/ml/models/policy-v6/weights/weights.json";

/**
 * Poids RL denses (policy-rl-v4, 312 episodes) — experimentaux : 38,5 % de win
 * rate mesure contre l'heuristique (200 confrontations miroir hors-seeds), pas
 * promus a la valeur `neural`.
 */
export const NEURAL_RL_WEIGHTS_PATH =
	"zengm2d/ml/models/policy-rl-v4/weights/weights.json";

export const loadNeuralWeights = async ()                         => {
	// Attribut d'import obligatoire en Node (ESM) pour un module JSON ; les
	// bundlers (rolldown) le comprennent aussi et en font un chunk separe.
	const mod = await import(
		"../../../ml/models/policy-v6/weights/weights.json",
		{ with: { type: "json" } }
	);
	return mod.default                            ;
};

export const loadNeuralRlWeights = async ()                         => {
	const mod = await import(
		"../../../ml/models/policy-rl-v4/weights/weights.json",
		{ with: { type: "json" } }
	);
	return mod.default                            ;
};
