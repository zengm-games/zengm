import type { MouseEvent } from "react";
import { bySport } from "../../common/sportFunctions.ts";
import type { Col } from "../../common/types.ts";
import BoxScoreRowBasketball from "./BoxScoreRow.basketball.tsx";
import BoxScoreRowFootball from "./BoxScoreRow.football.tsx";

export const BoxScoreRow = (props: {
	className?: string;
	cols: Col[];
	exhibition?: boolean;
	lastStarter?: boolean;
	liveGameInProgress?: boolean;
	onClick?: (event: MouseEvent<HTMLTableRowElement>) => void;
	p: unknown;
	season: number;
	stats: string[];
}) => {
	return bySport({
		baseball: BoxScoreRowFootball(props as any),
		basketball: BoxScoreRowBasketball(props),
		football: BoxScoreRowFootball(props as any),
		hockey: BoxScoreRowFootball(props as any),
	});
};
