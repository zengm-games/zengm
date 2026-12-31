import { getCellValue } from "./getCellValue.ts";
import type { DataTableCell } from "./index.tsx";

const getSearchVal = (value: DataTableCell): string => {
	const searchVal = getCellValue(value, "searchValue");

	if (searchVal === null || searchVal === undefined) {
		return "";
	}

	return String(searchVal);
};

export default getSearchVal;
