import type { ActionDecision, MatchPolicy, MoveIntent, PolicyView, PolicyPlayerView } from "./policy.ts";
export declare const contestOnPlayer: (view: PolicyView, player: PolicyPlayerView) => number;
export declare class HeuristicPolicy implements MatchPolicy {
    id: string;
    version: string;
    kind: "heuristic" | "neural";
    move(view: PolicyView): MoveIntent[];
    decide(view: PolicyView): ActionDecision[];
}
export declare const heuristicPolicy: HeuristicPolicy;
