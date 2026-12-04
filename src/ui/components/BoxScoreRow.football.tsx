import clsx from "clsx";
import type { MouseEvent } from "react";
import type { Col } from "../../common/types.ts";
import { getColAlignClass } from "../util/getColAlignClass.ts";
import { PlayerNameLabels } from "./PlayerNameLabels.tsx";
import { helpers } from "../util/helpers.ts";
import { BaseballDecision } from "../views/PlayerGameLog.tsx";

const width100 = {
	width: "100%",
};

const BoxScoreRow = ({
	allStarGame,
	className,
	cols,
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
	cols: Col[];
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
			{stats.map((stat, i) => (
				<td
					key={stat}
					className={clsx(
						getColAlignClass(cols[i]!),
						highlightCols?.includes(i) ? "sorting_highlight" : undefined,
					)}
				>
					{__SPORT === "baseball" && stat === "gmsc" && p.gsPit === 0
						? null
						: helpers.roundStat(p.processed[stat], stat, true)}
				</td>
			))}
			{seasonStats
				? seasonStats.map((stat, j) => {
						// Season stats come after game stats in cols
						const i = stats.length + j;
						return (
							<td
								key={stat}
								className={clsx(
									getColAlignClass(cols[i]!),
									highlightCols?.includes(i) ? "sorting_highlight" : undefined,
								)}
							>
								{helpers.roundStat(p.seasonStats[stat], stat, true)}
							</td>
						);
					})
				: null}
		</tr>
	);
};

export default BoxScoreRow;
