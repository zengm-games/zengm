import clsx from "clsx";
import type { Col } from "../../common/types.ts";

export const RatingWithChange = ({
	change,
	children,
}: {
	change: number;
	children?: number;
}) => {
	return (
		<>
			{children}
			{change !== 0 ? (
				<span
					className={clsx({
						"text-success": change > 0,
						"text-danger": change < 0,
					})}
				>
					{children !== undefined ? " " : null}({change > 0 ? "+" : null}
					{change})
				</span>
			) : null}
		</>
	);
};

export const wrappedRatingWithChange = (rating: number, change: number) => {
	const formatted = `${rating} ${change !== 0 ? `(${change > 0 ? "+" : ""}${change})` : ""}`;

	return {
		value: <RatingWithChange change={change}>{rating}</RatingWithChange>,
		exportValue: rating,
		sortValue: rating + (change + 500) / 1000,
		searchValue: formatted,
	};
};

// Use for columns containing wrappedRatingWithChange. Left aligned so the change can hang off the right side without shifting the rating.
export const ratingWithChangeCol = {
	align: "left",
} as const satisfies Partial<Col>;
