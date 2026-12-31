/**
 * Politique neuronale `neural-policy-v1` (spec sections 7.2 et 12.5).
 *
 * Elle enveloppe un modele exporte (JSON de poids, ou adaptateur TF.js via
 * `setForward`) et retombe sur la politique heuristique des que l'inference
 * echoue ou depasse le budget : le match ne s'interrompt jamais (spec section 14).
 *
 * Schema v3 : `PASS_TO_<k>` choisit le destinataire par slot (ordre
 * `passTargets`), ce qui leve le plafond structurel du PASS global (le
 * destinataire n'etait plus choisi par le modele mais par une regle fixe).
 *
 * `explore` : exploration pour les rollouts d'entrainement (RL/DAgger). Par
 * defaut l'inference est un argmax masque deterministe ; en exploration on
 * tire dans la softmax masquee (temperature) via le canal rng de la vue,
 * deterministicement pour un (seed, tick, decideur) donne. Jamais en match
 * officiel : ce reglage ne quitte pas le harnais d'entrainement.
 */
import { ACTIONS, PASS_SLOT_COUNT, passSlotOf } from "../features.js";
                                                 
import { HeuristicPolicy } from "./heuristic.js";
             
	               
	            
	           
	           
                     
import { passTargets } from "./policy.js";

                                                          

                              
	                                                                                   
	                
	                                                                 
	                    
  

/** Argmax masque deterministe (premier index en cas d'egalite). */
const maskedArgmax = (output          , actionMask          )         => {
	let best = -1;
	let bestValue = -Infinity;
	for (let i = 0; i < output.length; i++) {
		if (actionMask[i] !== 1) {
			continue;
		}
		if (output[i] > bestValue) {
			bestValue = output[i];
			best = i;
		}
	}
	return best;
};

/**
 * Tactiques (moteur 1.20.0) : la circulation demandee (`ballMovement`) module
 * la probabilite des actions PASS_TO_* par un facteur multiplicatif applique
 * apres la softmax du reseau (equilibre exact a 50). Aucun reentrainement :
 * le modele reste `policy-v6` / schema v3, et la neutralite est intacte.
 */
const PASS_MOVEMENT_GAIN = 0.6;

const applyPassMovementBias = (
	output          ,
	actionMask          ,
	ballMovement                    ,
)           => {
	const movement = ballMovement === undefined ? 50 : ballMovement;
	if (movement === 50) {
		return output;
	}
	const factor = Math.exp(((movement - 50) / 50) * PASS_MOVEMENT_GAIN);
	if (factor === 1) {
		return output;
	}
	const adjusted = output.slice();
	for (let i = 0; i < ACTIONS.length; i++) {
		if (ACTIONS[i].startsWith("PASS_TO_") && actionMask[i] === 1) {
			adjusted[i] = adjusted[i] * factor;
		}
	}
	return adjusted;
};

/** Tirage dans la distribution masquee (exploration d'entrainement). */
const maskedSample = (
	output          ,
	actionMask          ,
	explore                ,
	rng                                              ,
)         => {
	const legal           = [];
	for (let i = 0; i < output.length; i++) {
		if (actionMask[i] === 1) {
			legal.push(i);
		}
	}
	if (legal.length === 0) {
		return -1;
	}
	if (explore.epsilon > 0 && rng.bool(explore.epsilon)) {
		return legal[
			Math.min(legal.length - 1, Math.floor(rng.next() * legal.length))
		];
	}
	const temperature = explore.temperature > 0 ? explore.temperature : 1;
	let max = -Infinity;
	for (const i of legal) {
		const v = output[i] / temperature;
		if (v > max) {
			max = v;
		}
	}
	let sum = 0;
	const weights           = [];
	for (const i of legal) {
		const w = Math.exp(output[i] / temperature - max);
		weights.push(w);
		sum += w;
	}
	let draw = rng.next() * sum;
	for (let k = 0; k < legal.length; k++) {
		draw -= weights[k];
		if (draw <= 0) {
			return legal[k];
		}
	}
	return legal[legal.length - 1];
};

export class NeuralPolicy                        {
	id        ;
	version        ;
	kind                        ;
	net                  ;
	forwardFn                      ;
	fallback                 ;
	inferenceErrors        ;
	maxInferenceMs        ;
	explore                       ;

	constructor(options   
		                       
		                               
		                 
		            
		                        
		                                
	 ) {
		this.id = options.id ?? "neural-policy-v1";
		this.version = options.version ?? "1.0.0";
		this.kind = "neural";
		this.net = options.net ?? null;
		this.forwardFn = options.forward ?? null;
		this.fallback = new HeuristicPolicy();
		this.inferenceErrors = 0;
		this.maxInferenceMs = options.maxInferenceMs ?? 8;
		this.explore = options.explore ?? null;
	}

	onInferenceError()       {
		this.inferenceErrors++;
	}

	move(view            )               {
		// Le mouvement collectif partage (roles, coupes, ecrans) est deja dans
		// `movement.ts` ; cette politique n'a rien de specifique a ajouter.
		return this.fallback.move(view);
	}

	/** Distribution brute du reseau (harnais d'entrainement : log-probas RL). */
	probabilities(view            )           {
		if (!this.net && !this.forwardFn) {
			throw new Error("aucun modele charge");
		}
		const output = this.forwardFn
			? this.forwardFn(view.features)
			: this.net .forward(view.features);
		if (!output || output.length !== ACTIONS.length) {
			throw new Error("sortie de modele invalide");
		}
		return output;
	}

	decide(view            )                   {
		try {
			const output = applyPassMovementBias(
				this.probabilities(view),
				view.actionMask,
				view.ballMovement,
			);
			// Masquage des actions impossibles, puis argmax deterministe — ou tirage
			// masque en mode exploration (entrainement uniquement).
			const best = this.explore
				? maskedSample(output, view.actionMask, this.explore, view.rng)
				: maskedArgmax(output, view.actionMask);
			if (best < 0) {
				throw new Error("aucune action valide apres masquage");
			}
			const action = ACTIONS[best];
			if (action.startsWith("SHOOT")) {
				const shotType =
					action === "SHOOT_THREE"
						? "threePointer"
						: action === "SHOOT_LOW_POST"
							? "lowPost"
							: action === "SHOOT_AT_RIM"
								? "atRim"
								: "midRange";
				return [{ pid: view.handlerPid ?? -1, action, shotType }];
			}
			const slot = passSlotOf(action);
			if (slot >= 0) {
				// Destinataire designe par le reseau via le slot (schema v3).
				const targets = passTargets(
					view.players,
					view.possession,
					view.handlerPid,
				);
				const targetPid = targets[slot];
				if (targetPid === undefined) {
					throw new Error(`slot de passe ${slot} sans destinataire`);
				}
				// Garde-fou : le slot choisi etait masque (destinataire indisponible
				// au moment du masque) — le masque et `passTargets` peuvent diverger
				// si un coequipier a ete remplace entre les deux. Jamais en pratique
				// (meme tick), mais le repli explicite protege les replays.
				if (slot >= Math.min(targets.length, PASS_SLOT_COUNT)) {
					throw new Error(`slot de passe ${slot} hors limites`);
				}
				return [{ pid: view.handlerPid ?? -1, action, targetPid }];
			}
			return [{ pid: view.handlerPid ?? -1, action }];
		} catch (error) {
			this.onInferenceError();
			return this.fallback.decide(view);
		}
	}
}
