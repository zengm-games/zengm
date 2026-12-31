import type { ReactNode } from "react";

// DataTable cell with no meaningful sort or search value, like a button
export const wrappedActionCell = (value: ReactNode) => {
	return {
		value,
		searchValue: undefined,
		sortValue: undefined,
	};
};
