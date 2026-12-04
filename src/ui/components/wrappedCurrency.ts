import { helpers } from "../util/helpers.ts";

export const wrappedCurrency = (
	amount: number,
	initialUnits?: "M" | "",
	precision?: number,
) => {
	// fixedDecimals because this is for a table column
	const value = helpers.formatCurrency(amount, initialUnits, precision, {
		fixedDecimals: true,
	});

	return {
		value,
		sortValue: amount,
		searchValue: value,
	};
};
