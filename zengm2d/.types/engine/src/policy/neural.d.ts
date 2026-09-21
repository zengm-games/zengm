import type { NeuralNet } from "../neuralNet.ts";
import { HeuristicPolicy } from "./heuristic.ts";
import type { ActionDecision, MatchPolicy, MoveIntent, PolicyView } from "./policy.ts";
export type PolicyForward = (input: number[]) => number[];
export declare class NeuralPolicy implements MatchPolicy {
    id: string;
    version: string;
    kind: "heuristic" | "neural";
    net: NeuralNet | null;
    forwardFn: PolicyForward | null;
    fallback: HeuristicPolicy;
    inferenceErrors: number;
    maxInferenceMs: number;
    constructor(options: {
        net?: NeuralNet | null;
        forward?: PolicyForward | null;
        version?: string;
        id?: string;
        maxInferenceMs?: number;
    });
    onInferenceError(): void;
    move(view: PolicyView): MoveIntent[];
    decide(view: PolicyView): ActionDecision[];
}
