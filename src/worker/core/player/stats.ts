import statsBasketball from "./stats.basketball.ts";

const stats = statsBasketball as unknown as {
	derived: string[];
	max: string[];
	raw: string[];
	byPos?: string[];
};
export default stats;
