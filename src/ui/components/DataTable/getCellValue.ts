import { isValidElement } from "react";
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

// For error messages, to help find which table has the invalid cell
const describeCell = (cell: object) => {
	if (isValidElement(cell)) {
		const name =
			typeof cell.type === "string"
				? cell.type
				: typeof cell.type === "function"
					? cell.type.name
					: "unknown";
		return `React element <${name}>`;
	}

	return `object with keys ${JSON.stringify(Object.keys(cell))}`;
};

// Get the primitive value of a cell used for sorting or searching. React elements can't be sorted/searched, so they need an explicit sortValue/searchValue, which is enforced by the DataTableCell type.
export const getCellValue = (
	cell: DataTableCell,
	key: "sortValue" | "searchValue",
) => {
	if (cell === null || typeof cell !== "object") {
		return cell;
	}

	// Catches React elements used directly as cells, which the type check misses when the row data is inferred as any
	if (!Object.hasOwn(cell, "value")) {
		throw new Error(
			`DataTable cell has no value (${describeCell(cell)}). React elements need to be wrapped with an explicit sortValue and searchValue.`,
		);
	}

	if (Object.hasOwn(cell, key)) {
		return cell[key];
	}

	const { value } = cell;
	if (!isDataTablePrimitive(value)) {
		throw new Error(
			`DataTable cell with a non-primitive value has no ${key} (${describeCell(cell)})`,
		);
	}

	return value;
};
