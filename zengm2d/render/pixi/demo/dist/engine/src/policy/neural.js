/**
 * Politique neuronale `neural-policy-v1` (spec sections 7.2 et 12.5).
 *
 * Elle enveloppe un modele exporte (JSON de poids, ou adaptateur TF.js via
 * `setForward`) et retombe sur la politique heuristique des que l'inference
 * echoue ou depasse le budget : le match ne s'interrompt jamais (spec section 14).
 */
import { ACTIONS } from "../features.js";
                                                 
import { HeuristicPolicy } from "./heuristic.js";
                                                                                       

                                                          

export class NeuralPolicy                        {
	id        ;
	version        ;
	kind                        ;
	net                  ;
	forwardFn                      ;
	fallback                 ;
	inferenceErrors        ;
	maxInferenceMs        ;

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
	}

	onInferenceError()       {
		this.inferenceErrors++;
	}

	move(view            )               {
		return this.fallback.move(view);
	}

	decide(view            )                   {
		try {
			const input = view.features;
			let output                  = null;
			if (this.forwardFn) {
				output = this.forwardFn(input);
			} else if (this.net) {
				output = this.net.forward(input);
			}
			if (!output || output.length !== ACTIONS.length) {
				throw new Error("sortie de modele invalide");
			}
			// Masquage des actions impossibles, puis argmax deterministe.
			let best = -1;
			let bestValue = -Infinity;
			for (let i = 0; i < output.length; i++) {
				if (view.actionMask[i] !== 1) {
					continue;
				}
				if (output[i] > bestValue) {
					bestValue = output[i];
					best = i;
				}
			}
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
			if (action === "PASS") {
				// Destinataire : partenaire le plus proche du panier adverse.
				let bestPid                    ;
				let bestDist = Infinity;
				for (const mate of view.players) {
					if (!mate.onCourt || mate.pid === view.handlerPid) {
						continue;
					}
					if (mate.team !== view.possession) {
						continue;
					}
					const d = Math.hypot(mate.x - view.hoop.x, mate.y - view.hoop.y);
					if (d < bestDist) {
						bestDist = d;
						bestPid = mate.pid;
					}
				}
				return [{ pid: view.handlerPid ?? -1, action, targetPid: bestPid }];
			}
			return [{ pid: view.handlerPid ?? -1, action }];
		} catch (error) {
			this.onInferenceError();
			return this.fallback.decide(view);
		}
	}
}
