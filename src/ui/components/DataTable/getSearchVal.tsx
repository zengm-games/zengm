import { getCellValue } from "./getCellValue.ts";
import type { DataTableCell } from "./index.tsx";

const getSearchVal = (
	value: DataTableCell,
	toLowerCase: boolean = true,
): string => {
	try {
		const searchVal = getCellValue(value, "searchValue");

		if (searchVal != null) {
			return toLowerCase
				? searchVal.toString().toLowerCase()
				: searchVal.toString();
		}

		return "";
	} catch (error) {
		console.error(`getSearchVal error on value "${String(value)}"`, error);
		return "";
	}
};

export default getSearchVal;
