import clsx from "clsx";
import { helpers } from "../util/helpers.ts";

export const StatWithChange = ({
	change,
	children,
	stat,
}: {
	change: number;
	children: number;
	stat: string;
}) => {
	return (
		<>
			{helpers.roundStat(children, stat)}
			{change !== 0 ? (
				<span
					className={clsx({
						"text-success": change > 0,
						"text-danger": change < 0,
					})}
				>
					{" "}
					({change > 0 ? "+" : null}
					{helpers.roundStat(change, stat)})
				</span>
			) : null}
		</>
	);
};

export const wrappedStatWithChange = (
	value: number,
	change: number,
	stat: string,
) => {
	return {
		value: (
			<StatWithChange change={change} stat={stat}>
				{value}
			</StatWithChange>
		),
		sortValue: value,
		searchValue: helpers.roundStat(value, stat),
	};
};
