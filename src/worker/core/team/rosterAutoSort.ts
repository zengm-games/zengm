import rosterAutoSortBasketball from "./rosterAutoSort.basketball.ts";

const rosterAutoSort = async (
	tid: number,
	onlyNewPlayers?: boolean,
	pos?: string,
) => {
	await rosterAutoSortBasketball(tid, onlyNewPlayers);
};

export default rosterAutoSort;
