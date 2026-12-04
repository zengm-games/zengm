import type { PlayerWithoutKey } from "../../common/types.ts";

type PlayerLike = {
	pid?: number;
	srID?: string;
};

type PickLike = {
	p: PlayerLike;
};

export const getLockedCount = (round: number) => {
	return Math.floor((round - 1) / 2);
};

export const isDuplicatePlayer = (p: PlayerLike, picks: readonly PickLike[]) => {
	if (p.srID !== undefined) {
		return picks.some(
			(pick) => pick.p.srID !== undefined && pick.p.srID === p.srID,
		);
	}

	if (p.pid !== undefined) {
		return picks.some(
			(pick) => pick.p.pid !== undefined && pick.p.pid === p.pid,
		);
	}

	return false;
};

export const countPickablePlayers = (
	players: {
		p: PlayerLike;
		locked: boolean;
	}[],
	picks: readonly PickLike[],
) => {
	return players.filter(({ p, locked }) => {
		return !locked && !isDuplicatePlayer(p, picks);
	}).length;
};

export const getPickValidationError = ({
	playerInfo,
	picks,
}: {
	playerInfo:
		| {
				p: PlayerWithoutKey;
				locked: boolean;
		  }
		| undefined;
	picks: readonly PickLike[];
}) => {
	if (!playerInfo) {
		return "Invalid player";
	}

	if (playerInfo.locked) {
		return "This player is locked";
	}

	if (isDuplicatePlayer(playerInfo.p, picks)) {
		return "You already drafted this player";
	}
};
