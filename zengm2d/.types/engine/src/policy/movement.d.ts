import type { MoveIntent, PolicyPlayerView, PolicyView } from "./policy.ts";
export type BallScreenPhase = "walk" | "set" | "hold" | "after";
/** Phase du PnR a un instant de possession ; null = termine (ou pas de plan). */
export declare const ballScreenPhase: (elapsed: number) => BallScreenPhase | null;
/** Poseur d'ecran sur ballon : designe par le systeme, role roller, sinon score. */
export declare const pickBallScreenSetter: (view: PolicyView, handler?: PolicyPlayerView | null) => PolicyPlayerView | null;
export type ScreenCoordination = {
    screenPhase: BallScreenPhase | null;
    screenSetterPid: number | null;
    screenMismatch: "handler" | "roller" | null;
};
/**
 * Etat de coordination du PnR, derive de la geometrie quand le moteur ne l'a pas
 * deja pose dans `view.coordination`. Le mismatch n'existe que lorsque l'ecran
 * est pose (hold/after) sur un switch : avant l'ecran, personne n'a change
 * d'adversaire.
 */
export declare const screenCoordination: (view: PolicyView) => ScreenCoordination;
export declare const computeMoveIntents: (view: PolicyView) => MoveIntent[];
