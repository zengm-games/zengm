import processLiveGameEventsBasketball from "./processLiveGameEvents.basketball.tsx";

// Mutates boxScore!!!
export const processLiveGameEvents = ({
	events,
	boxScore,
	overtimes,
	quarters,
	sportState,
}: {
	events: any[];
	boxScore: any;
	overtimes: number;
	quarters: any[];
	sportState: any;
}): any => {
	return processLiveGameEventsBasketball({
		events,
		boxScore,
		overtimes,
		quarters,
	});
};
