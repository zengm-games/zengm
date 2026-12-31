import BoxScoreBasketball from "./BoxScore.basketball.tsx";

export const BoxScore = (props: {
	boxScore: unknown;
	Row: unknown;
	forceRowUpdate: boolean;
	sportState?: unknown;
}) => {
	return BoxScoreBasketball(props);
};
