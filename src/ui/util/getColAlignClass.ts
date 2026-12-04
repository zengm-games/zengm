import type { Col } from "../../common/types.ts";

// Use these directly for tables with hardcoded columns, otherwise use getColAlignClass. Left needs no class, it's the default for table cells.
export const alignClasses = {
	left: undefined,
	center: "cell-align-center",
	right: "cell-align-right",
} as const;

// Data (numbers and W-L records) is right aligned so digits line up by place value (along with tabular-nums on .table), labels are left aligned. Set align on a Col to override.
const rightAlignedSortTypes = new Set<Col["sortType"]>([
	"lastTen",
	"number",
	"record",
]);

export const getColAlignClass = (col: Col) => {
	const align =
		col.align ?? (rightAlignedSortTypes.has(col.sortType) ? "right" : "left");
	return alignClasses[align];
};
