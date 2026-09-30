import type { NeuralNet } from "../neuralNet.ts";
import { HeuristicPolicy } from "./heuristic.ts";
import type { ActionDecision, MatchPolicy, MoveIntent, PolicyView } from "./policy.ts";
export type PolicyForward = (input: number[]) => number[];
export type ExploreOptions = {
    /** Probabilite de tirer une action legale uniformement (au lieu de la softmax). */
    epsilon: number;
    /** Temperature de la softmax masquee (1 = logits tels quels). */
    temperature: number;
};
export declare class NeuralPolicy implements MatchPolicy {
    id: string;
    version: string;
    kind: "heuristic" | "neural";
    net: NeuralNet | null;
    forwardFn: PolicyForward | null;
    fallback: HeuristicPolicy;
    inferenceErrors: number;
    maxInferenceMs: number;
    explore: ExploreOptions | null;
    constructor(options: {
        net?: NeuralNet | null;
        forward?: PolicyForward | null;
        version?: string;
        id?: string;
        maxInferenceMs?: number;
        explore?: ExploreOptions | null;
    });
    onInferenceError(): void;
    move(view: PolicyView): MoveIntent[];
    /** Distribution brute du reseau (harnais d'entrainement : log-probas RL). */
    probabilities(view: PolicyView): number[];
    decide(view: PolicyView): ActionDecision[];
}
