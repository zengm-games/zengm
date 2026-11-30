import type { ReactNode } from "react";
import { helpers } from "../../util/helpers.ts";
import type { DataTableWrappedCell } from "../../components/DataTable/index.tsx";

export const SeasonLink = ({
	className,
	pid,
	season,
}: {
	className?: string;
	pid: number;
	season: number;
}) => {
	return (
		<a
			className={className}
			href={helpers.leagueUrl(["player_game_log", pid, season])}
		>
			{season}
		</a>
	);
};

export const highlightLeaderText = (
	<>
		<span className="highlight-leader">Bold</span> indicates league leader
	</>
);

export const MaybeBold = ({
	bold,
	children,
}: {
	bold: boolean | undefined;
	children: ReactNode;
}) => {
	if (bold) {
		return <span className="highlight-leader">{children}</span>;
	}

	return children;
};

export const wrappedMaybeBold = (
	bold: boolean | undefined,
	cell: string | number | undefined | DataTableWrappedCell,
): DataTableWrappedCell => {
	if (typeof cell === "object") {
		return {
			...cell,
			value: <MaybeBold bold={bold}>{cell.value}</MaybeBold>,
		};
	}

	return {
		value: <MaybeBold bold={bold}>{cell}</MaybeBold>,
		sortValue: cell,
		searchValue: cell,
	};
};
