import type { MouseEvent } from "react";
import BoxScoreRowBasketball from "./BoxScoreRow.basketball.tsx";

export const BoxScoreRow = (props: {
	className?: string;
	colAlignClasses: (string | undefined)[];
	exhibition?: boolean;
	lastStarter?: boolean;
	liveGameInProgress?: boolean;
	onClick?: (event: MouseEvent<HTMLTableRowElement>) => void;
	p: unknown;
	season: number;
	stats: string[];
}) => {
	return BoxScoreRowBasketball(props);
};
