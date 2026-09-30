/**
 * Selection de la politique de decision du moteur (spec section 7.2).
 *
 * Deux politiques jouables :
 *  - `heuristic` : regles deterministes, reference de calibration (17/17 stats
 *    dans ±10 %) — c'est le defaut, y compris pour les ligues existantes ;
 *  - `neural`    : MLP entraine dans le repo (`ml/models/policy-v3`), infere en
 *    TypeScript pur, sans dependance TF.js.
 *
 * Chargement paresseux : les poids (~565 Ko) ne sont importes que si un match
 * demande `neural` ; sinon `createPolicy` ne tire aucun chunk supplementaire.
 * Une seule instance est mise en cache (le reseau est sans etat), donc un jour
 * de matchs ne recharge pas les poids.
 *
 * Mode degrade documente (spec section 14) : si les poids manquent ou sont
 * invalides, on retombe sur l'heuristique — un match ne peut jamais etre perdu
 * a cause de l'IA. L'appelant voit la difference via `result.policyId`.
 */
import { NeuralNet,                    } from "../neuralNet.js";
import { FEATURE_COUNT, FEATURE_SCHEMA } from "../features.js";
import { HeuristicPolicy } from "./heuristic.js";
import { NeuralPolicy } from "./neural.js";
                                               
import {
	loadNeuralRlWeights,
	loadNeuralWeights,
	NEURAL_POLICY_ID,
	NEURAL_RL_POLICY_ID,
} from "./weights.js";

// Re-export : l'appelant (worker, UI, tests) n'a besoin que du module de selection.
export {
	loadNeuralWeights,
	loadNeuralRlWeights,
	NEURAL_POLICY_ID,
	NEURAL_RL_POLICY_ID,
} from "./weights.js";

/** Choix exposes au joueur (reglage `zengm2dPolicy`). */
                                                                   

export const POLICY_SELECTIONS                    = [
	"heuristic",
	"neural",
	"neural-rl",
];

/** Identifiant de politique effectivement utilise, pour un choix donne. */
export const policyIdForSelection = (selection                 )         =>
	selection === "neural"
		? NEURAL_POLICY_ID
		: selection === "neural-rl"
			? NEURAL_RL_POLICY_ID
			: new HeuristicPolicy().id;

/** Choix correspondant a un identifiant de politique (descripteur de rejeu). */
export const selectionForPolicyId = (policyId        )                  =>
	policyId === NEURAL_POLICY_ID
		? "neural"
		: policyId === NEURAL_RL_POLICY_ID
			? "neural-rl"
			: "heuristic";

const parseSelection = (selection                    )                  =>
	selection === "neural"
		? "neural"
		: selection === "neural-rl"
			? "neural-rl"
			: "heuristic";

/**
 * Construit la politique neuronale a partir de poids charges. Separe de
 * `createPolicy` pour pouvoir tester le mode degrade (poids invalides).
 */
export const buildNeuralPolicy = (
	weights         ,
	id         = NEURAL_POLICY_ID,
)               => {
	const net = NeuralNet.fromJson(weights                 );
	// Un modele entraine sur un autre agencement de features peut avoir la bonne
	// largeur et predire n'importe quoi sans jamais le dire : c'est exactement
	// ainsi que policy-v2 a continue de jouer apres le passage du moteur au
	// schema v2 (134 = 134, mais deux valeurs deplacees). Le garde fait tomber
	// sur l'heuristique bruyamment, pas sur un reseau de travers.
	if (net.json.featureSchema !== FEATURE_SCHEMA) {
		throw new Error(
			`poids entraines sur ${net.json.featureSchema}, moteur en ${FEATURE_SCHEMA}`,
		);
	}
	if (net.inputSize !== FEATURE_COUNT) {
		throw new Error(
			`poids en ${net.inputSize} entrees, moteur en ${FEATURE_COUNT}`,
		);
	}
	return new NeuralPolicy({
		net,
		id,
		version: net.json.version ?? "1.0.0",
	});
};

const cache = new Map                              ();

/**
 * Politique du moteur pour un choix donne. Ne leve jamais : en cas d'echec du
 * chargement des poids, l'heuristique est renvoyee (mode degrade).
 */
export const createPolicy = async (
	selection                    ,
)                       => {
	const parsed = parseSelection(selection);
	const cached = cache.get(parsed);
	if (cached) {
		return cached;
	}

	let policy             ;
	if (parsed === "neural" || parsed === "neural-rl") {
		try {
			policy =
				parsed === "neural"
					? buildNeuralPolicy(await loadNeuralWeights())
					: buildNeuralPolicy(await loadNeuralRlWeights(), NEURAL_RL_POLICY_ID);
		} catch (error) {
			console.error(
				`[zengm2d] politique neuronale indisponible (${parsed}), repli heuristique : ${(error         ).message}`,
			);
			policy = new HeuristicPolicy();
		}
	} else {
		policy = new HeuristicPolicy();
	}

	cache.set(parsed, policy);
	return policy;
};

/** Vide le cache (tests, changement de modele a chaud). */
export const resetPolicyCache = ()       => {
	cache.clear();
};
