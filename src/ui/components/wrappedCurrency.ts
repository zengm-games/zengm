import { helpers } from "../util/helpers.ts";

// For amounts that are shown in a column, like in a table, so they line up with each other. Use this for anything else in the column too, like a total in the footer.
export const formatCurrencyForColumn = (
	amount: number,
	initialUnits?: "M" | "",
	precision?: number,
) => {
	return helpers.formatCurrency(amount, initialUnits, precision, {
		fixedDecimals: true,
	});
};

export const wrappedCurrency = (
	amount: number,
	initialUnits?: "M" | "",
	precision?: number,
) => {
	const value = formatCurrencyForColumn(amount, initialUnits, precision);

	return {
		value,
		sortValue: amount,
		searchValue: value,
	};
};
