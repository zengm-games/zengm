import clsx from "clsx";
import type { MouseEvent } from "react";
import { PlayerNameLabels } from "./PlayerNameLabels.tsx";
import { helpers } from "../util/helpers.ts";
import { BaseballDecision } from "../views/PlayerGameLog.tsx";

const width100 = {
	width: "100%",
};

const BoxScoreRow = ({
	allStarGame,
	className,
	colAlignClasses,
	exhibition,
	highlightCols,
	onClick,
	p,
	stats,
	season,
	seasonStats,
}: {
	allStarGame?: boolean;
	className?: string;
	colAlignClasses: (string | undefined)[];
	exhibition?: boolean;
	highlightCols?: number[];
	onClick?: (event: MouseEvent<HTMLTableRowElement>) => void;
	p: any;
	stats: string[];
	season: number;
	seasonStats?: string[];
}) => {
	return (
		<tr className={className} onClick={onClick}>
			<td>{__SPORT === "baseball" && !p.gs ? null : p.pos}</td>
			<td style={width100}>
				<PlayerNameLabels
					injury={p.injury}
					jerseyNumber={p.jerseyNumber}
					pid={p.pid}
					skills={p.skills}
					legacyName={p.name}
					disableNameLink={exhibition}
					season={season}
				/>
				{__SPORT === "baseball" ? (
					<BaseballDecision
						className="ms-2"
						p={p}
						hideRecord={!!(allStarGame || exhibition)}
						wlColors
					/>
				) : null}
			</td>
			{[...stats, ...(seasonStats ?? [])].map((stat, i) => {
				// Season stats come after game stats
				let value;
				if (i >= stats.length) {
					value = helpers.roundStat(p.seasonStats[stat], stat, true);
				} else if (__SPORT === "baseball" && stat === "gmsc" && p.gsPit === 0) {
					value = null;
				} else {
					value = helpers.roundStat(p.processed[stat], stat, true);
				}

				return (
					<td
						key={i}
						className={clsx(colAlignClasses[i], {
							sorting_highlight: highlightCols?.includes(i),
						})}
					>
						{value}
					</td>
				);
			})}
		</tr>
	);
};

export default BoxScoreRow;
