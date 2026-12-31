import { POSITION_COUNTS } from "../../common/constants.ts";

// Number of players at a position compared to the recommended number, like "2/3", or "QB: 2/3" with showPos
export const RecommendedCount = ({
	count,
	pos,
	showPos,
}: {
	count: number;
	pos: string;
	showPos?: boolean;
}) => {
	const target = Math.floor(POSITION_COUNTS[pos]!);

	return (
		<span
			className={
				count === 0 || count / target < 2 / 3 ? "text-danger" : undefined
			}
			title="Number of players, compared to the recommended number"
		>
			{showPos ? `${pos}: ` : null}
			{count}/{target}
		</span>
	);
};
