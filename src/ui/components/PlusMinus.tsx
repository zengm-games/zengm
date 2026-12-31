import { helpers } from "../util/helpers.ts";

export const PlusMinus = ({
	children,
	decimalPlaces = 1,
}: {
	children: number | null | undefined;
	decimalPlaces?: number;
}) => {
	if (children === null || children === undefined) {
		return null;
	}

	const formattedNumber = helpers.plusMinus(children, decimalPlaces);

	// Color based on the displayed sign, so a number that rounds to 0 is not colored
	let className;
	if (formattedNumber.startsWith("+")) {
		className = "tw:text-green-600 tw:dark:text-green-400";
	} else if (formattedNumber.startsWith("-")) {
		className = "tw:text-red-600 tw:dark:text-red-400";
	}

	return <span className={className}>{formattedNumber}</span>;
};

export const wrappedPlusMinus = (
	value: number | undefined,
	decimalPlaces?: number,
) => {
	return {
		value: <PlusMinus decimalPlaces={decimalPlaces}>{value}</PlusMinus>,
		searchValue: value,
		sortValue: value,
	};
};
