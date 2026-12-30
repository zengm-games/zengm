import BoxScoreBasketball from "./BoxScore.basketball.tsx";

export const BoxScore = (props: {
	boxScore: any;
	Row: any;
	forceRowUpdate: boolean;
	sportState?: any;
}) => {
	return BoxScoreBasketball(props);
};
