/**
 * Inference d'un MLP en TypeScript pur (spec section 12.5).
 * Permet d'utiliser le modele entraine sans `@tensorflow/tfjs`, notamment dans
 * les tests et en mode degrade. Le format JSON est produit par ml/export.
 */
export type NeuralActivation = "relu" | "softmax" | "linear";
export type NeuralLayer = {
    weights: number[][];
    bias: number[];
    activation: NeuralActivation;
};
export type NeuralNetJson = {
    schema: "zengm2d.nn.v1";
    name: string;
    version: string;
    datasetId: string;
    inputSize: number;
    outputSize: number;
    featureSchema: string;
    layers: NeuralLayer[];
    metrics?: Record<string, number>;
    trainedAt?: string;
};
export declare class NeuralNet {
    json: NeuralNetJson;
    constructor(json: NeuralNetJson);
    static fromJson(json: NeuralNetJson): NeuralNet;
    get inputSize(): number;
    get outputSize(): number;
    forward(input: number[]): number[];
    /** Argmax deterministe (premier index en cas d'egalite). */
    argmax(input: number[]): number;
}
