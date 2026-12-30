import type { MouseEvent } from "react";
import BoxScoreRowBasketball from "./BoxScoreRow.basketball.tsx";

export const BoxScoreRow = (props: {
	className?: string;
	exhibition?: boolean;
	lastStarter?: boolean;
	liveGameInProgress?: boolean;
	onClick?: (event: MouseEvent<HTMLTableRowElement>) => void;
	p: any;
	season: number;
	stats?: string[];
}) => {
	return BoxScoreRowBasketball(props);
};
