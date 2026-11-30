import type { DataTableCell, DataTablePrimitive } from "./index.tsx";

const isDataTablePrimitive = (value: unknown): value is DataTablePrimitive => {
	return (
		value === null ||
		value === undefined ||
		typeof value === "string" ||
		typeof value === "number" ||
		typeof value === "boolean"
	);
};

// Get the primitive value of a cell used for sorting or searching. React elements can't be sorted/searched, so they need an explicit sortValue/searchValue, which is enforced by the DataTableCell type.
export const getCellValue = (
	cell: DataTableCell,
	key: "sortValue" | "searchValue",
) => {
	if (cell === null || typeof cell !== "object") {
		return cell;
	}

	if (Object.hasOwn(cell, key)) {
		return cell[key];
	}

	const { value } = cell;
	if (!isDataTablePrimitive(value)) {
		throw new Error(`DataTable cell with a non-primitive value has no ${key}`);
	}

	return value;
};
