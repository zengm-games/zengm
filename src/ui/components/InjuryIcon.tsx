import { useId } from "react";
import { OverlayTrigger, Tooltip } from "react-bootstrap";
import { timeBetweenGames } from "../../common/timeBetweenGames.ts";
import type { PlayerInjury } from "../../common/types.ts";

export const showsInjuryIcon = (injury: PlayerInjury) => {
	return (
		injury.gamesRemaining === -1 ||
		injury.gamesRemaining > 0 ||
		injury.type !== "Healthy"
	);
};

export const InjuryIcon = ({
	className = "",
	injury,
}: {
	className?: string;
	injury?: PlayerInjury & {
		playingThrough?: boolean;
	};
}) => {
	const tooltipId = useId();

	if (injury === undefined || !showsInjuryIcon(injury)) {
		return null;
	}

	const colorClass = injury.playingThrough ? "warning" : "danger";

	let info;
	if (injury.gamesRemaining === -1) {
		// This is used in box scores, where it would be confusing to display "out X more days" in old box scores
		info = {
			title: injury.type,
			text: "+",
		};
	} else {
		let title = `${injury.type}, out ${
			injury.gamesRemaining
		} more ${timeBetweenGames(injury.gamesRemaining)}`;
		if (injury.playingThrough) {
			title += ", played through injury";
		}

		info = {
			title,
			text: injury.gamesRemaining,
		};
	}

	return (
		<OverlayTrigger
			trigger={["hover", "focus", "click"]}
			overlay={<Tooltip id={tooltipId}>{info.title}</Tooltip>}
		>
			<span className={`badge bg-${colorClass} badge-injury ${className}`}>
				{info.text}
			</span>
		</OverlayTrigger>
	);
};
