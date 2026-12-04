import clsx from "clsx";
import type { MouseEvent } from "react";
import { PlayerNameLabels } from "./PlayerNameLabels.tsx";
import { helpers } from "../util/helpers.ts";
import type { Col } from "../../common/types.ts";
import { getColAlignClass } from "../util/getColAlignClass.ts";

// Formats a stat for a player or a team total, since they have the same raw stats
export const formatBoxScoreStat = (p: any, stat: string) => {
	if (stat === "min") {
		return helpers.formatNumber(p.min, "minutes");
	}
	if (stat === "fg" || stat === "tp" || stat === "ft") {
		return `${p[stat]}-${p[`${stat}a`]}`;
	}
	if (stat === "trb") {
		return p.drb + p.orb;
	}
	if (stat === "pm") {
		return helpers.plusMinus(p.pm, 0);
	}
	if (stat === "gmsc") {
		return helpers.gameScore(p).toFixed(1);
	}
	return p[stat];
};

const BoxScoreRow = ({
	className,
	cols,
	exhibition,
	lastStarter,
	liveGameInProgress,
	onClick,
	p,
	season,
	stats,
}: {
	className?: string;
	cols: Col[];
	exhibition?: boolean;
	lastStarter?: boolean;
	liveGameInProgress?: boolean;
	onClick?: (event: MouseEvent<HTMLTableRowElement>) => void;
	p: any;
	season: number;
	stats: string[];
}) => {
	const showDNP =
		p.min === 0 &&
		(!liveGameInProgress ||
			(p.injury.gamesRemaining > 0 && !p.injury.playingThrough));

	const statCols = showDNP ? (
		<td colSpan={stats.length} className="text-center">
			DNP -{" "}
			{p.injury.gamesRemaining === 0 || p.injury.playingThrough
				? "Coach's decision"
				: p.injury.type}
		</td>
	) : (
		stats.map((stat, i) => (
			<td className={getColAlignClass(cols[i]!)} key={stat}>
				{formatBoxScoreStat(p, stat)}
			</td>
		))
	);

	return (
		<tr
			className={clsx(className, {
				separator: lastStarter,
			})}
			onClick={onClick}
		>
			<td>
				<PlayerNameLabels
					injury={p.injury}
					jerseyNumber={p.jerseyNumber}
					pid={p.pid}
					skills={p.skills}
					legacyName={p.name}
					disableNameLink={exhibition}
					season={season}
				/>
			</td>
			{typeof p.abbrev === "string" ? (
				<td>
					<a href={helpers.leagueUrl(["roster", `${p.abbrev}_${p.tid}`])}>
						{p.abbrev}
					</a>
				</td>
			) : null}
			<td>{p.pos}</td>
			{statCols}
		</tr>
	);
};

export default BoxScoreRow;
