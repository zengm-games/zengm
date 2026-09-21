/**
 * Inference d'un MLP en TypeScript pur (spec section 12.5).
 * Permet d'utiliser le modele entraine sans `@tensorflow/tfjs`, notamment dans
 * les tests et en mode degrade. Le format JSON est produit par ml/export.
 */
                                                             

                           
	                    
	               
	                             
  

                             
	                        
	             
	                
	                  
	                  
	                   
	                      
	                      
	                                 
	                   
  

const relu = (x        )         => (x > 0 ? x : 0);

const softmax = (values          )           => {
	let max = -Infinity;
	for (const v of values) {
		if (v > max) {
			max = v;
		}
	}
	let sum = 0;
	const out           = [];
	for (const v of values) {
		const e = Math.exp(v - max);
		out.push(e);
		sum += e;
	}
	for (let i = 0; i < out.length; i++) {
		out[i] = out[i] / sum;
	}
	return out;
};

export class NeuralNet {
	json               ;

	constructor(json               ) {
		if (json.schema !== "zengm2d.nn.v1") {
			throw new Error(`NeuralNet: schema inconnu (${String(json.schema)})`);
		}
		if (!Array.isArray(json.layers) || json.layers.length === 0) {
			throw new Error("NeuralNet: aucune couche");
		}
		if (json.layers[0].weights.length > 0 && json.layers[0].weights[0].length !== json.inputSize) {
			throw new Error("NeuralNet: taille d'entree incoherente");
		}
		this.json = json;
	}

	static fromJson(json               )            {
		return new NeuralNet(json);
	}

	get inputSize()         {
		return this.json.inputSize;
	}

	get outputSize()         {
		return this.json.outputSize;
	}

	forward(input          )           {
		if (input.length !== this.json.inputSize) {
			throw new Error(`NeuralNet: entree de taille ${input.length} au lieu de ${this.json.inputSize}`);
		}
		let values = input;
		for (const layer of this.json.layers) {
			const out = new Array(layer.bias.length);
			for (let j = 0; j < layer.bias.length; j++) {
				const row = layer.weights[j];
				let sum = layer.bias[j];
				for (let i = 0; i < row.length; i++) {
					sum += row[i] * values[i];
				}
				out[j] = layer.activation === "relu" ? relu(sum) : sum;
			}
			values = layer.activation === "softmax" ? softmax(out) : out;
		}
		return values;
	}

	/** Argmax deterministe (premier index en cas d'egalite). */
	argmax(input          )         {
		const out = this.forward(input);
		let best = 0;
		for (let i = 1; i < out.length; i++) {
			if (out[i] > out[best]) {
				best = i;
			}
		}
		return best;
	}
}
