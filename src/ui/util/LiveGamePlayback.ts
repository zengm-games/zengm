import {
	LiveGamePlaybackBasketball,
	type SportState as SportStateBasketball,
} from "./LiveGamePlayback.basketball.tsx";

export type LiveGamePlayback = LiveGamePlaybackBasketball;

type SportStateBaseball = {
	bases: [number | undefined, number | undefined, number | undefined];
	outs: number;
	balls: number;
	strikes: number;
};

export type LiveGameSportState =
	| LiveGamePlayback["sportState"]
	| SportStateBaseball
	| undefined;

// Only baseball tracks outs (not present in the basketball-only build)
export const isSportStateBaseball = (
	sportState: LiveGameSportState,
): sportState is SportStateBaseball =>
	sportState !== undefined && "outs" in sportState;

// Only basketball tracks free throws remaining
export const isSportStateBasketball = (
	sportState: LiveGameSportState,
): sportState is SportStateBasketball =>
	sportState !== undefined && "ftRemaining" in sportState;

// The box score and events come untyped from the worker.
export const LiveGamePlayback = LiveGamePlaybackBasketball;
