import type { SortType } from "../../../common/types.ts";
import { getCellValue } from "./getCellValue.ts";
import type { DataTableCell } from "./index.tsx";
import { helpers } from "../../util/helpers.ts";
import { normalizeIntl } from "../../../common/normalizeIntl.ts";
import { POSITIONS } from "../../../common/constants.ts";

// undefined means no value
export type SortVal = number | string | undefined;

const getNumberSortVal = (sortVal: string | number): number => {
	if (typeof sortVal === "number") {
		return sortVal;
	}

	// "" happens for game highs with no value, like a player with 0 GP
	if (sortVal === "--:--" || sortVal === "" || sortVal === "-inf") {
		// Sort below 0
		return -Infinity;
	}

	if (sortVal === "inf") {
		return Infinity;
	}

	if (sortVal.includes(":")) {
		const parts = sortVal.split(":");
		const minutes = parts[0] ? Number.parseInt(parts[0]) : 0;
		const seconds = parts[1] ? Number.parseInt(parts[1]) : 0;
		return minutes + seconds / 60;
	}

	return helpers.localeParseFloat(sortVal.replaceAll(",", ""));
};

export const getDraftPickSortVal = (sortVal: string) => {
	const [round, pick] = sortVal.split("-"); // This assumes no league has more than a million teams lol

	let number;
	if (round !== undefined && pick !== undefined) {
		number = Number.parseInt(round) * 1000000 + Number.parseInt(pick);
	}

	// Handle any weird values, like "none" or "undrafted" or whatever. Such as on "Best Player at Every Pick"
	if (number === undefined || Number.isNaN(number)) {
		return Infinity;
	}
	return number;
};

const getSortVal = (
	value: DataTableCell,
	sortType: SortType | undefined,
): SortVal => {
	let cellValue;
	try {
		cellValue = getCellValue(value, "sortValue");
	} catch (error) {
		console.error(
			`getSortVal error on value "${String(value)}" and sortType "${String(
				sortType,
			)}"`,
			error,
		);
		return undefined;
	}

	if (cellValue === null || cellValue === undefined) {
		if (sortType === "number" || sortType === "record") {
			// Sort below everything else
			return -Infinity;
		}

		return undefined;
	}

	const sortVal =
		typeof cellValue === "boolean" ? Number(cellValue) : cellValue;

	if (sortType === "number") {
		return getNumberSortVal(sortVal);
	}

	if (typeof sortVal === "number") {
		return sortVal;
	}

	if (sortType === "lastTen") {
		const [won] = sortVal.split("-");
		if (won === undefined) {
			return undefined;
		}

		return Number.parseInt(won);
	}

	if (sortType === "draftPick") {
		return getDraftPickSortVal(sortVal);
	}

	if (sortType === "record") {
		return helpers.getRecordNumericValue(sortVal);
	}

	if (sortType === "country") {
		// Switch something like "Alabama, USA" to "USA, Alabama" so it sorts on country first
		const parts = sortVal.split(", ");
		parts.reverse();
		return parts.join(", ");
	}

	if (sortType === "pos") {
		return POSITIONS.indexOf(sortVal);
	}

	return normalizeIntl(sortVal);
};

export default getSortVal;
