import { use } from "react";
import { DataTableContext } from "./contexts.ts";
import getSearchVal from "./getSearchVal.tsx";
import type { DataTableCell, DataTableRow, MetadataType } from "./index.tsx";

// With pagination or filtering, only some rows are rendered, so column widths would change as you page through the table or as its data changes. To prevent that, the cells most likely to be the widest in each column (from all rows) are rendered in hidden zero height rows at the bottom of the table, so the browser sizes each column to fit the widest content on any page.

// Text length is only an estimate of rendered width, so use the top few cells in each column, rather than just the longest
const NUM_CANDIDATES = 3;

const getWidthEstimate = (cell: DataTableCell) => {
	if (
		cell !== null &&
		typeof cell === "object" &&
		cell.widthEstimate !== undefined
	) {
		return cell.widthEstimate;
	}

	return getSearchVal(cell).length;
};

// colIndexes are the displayed columns, in display order
export const getSizerRows = ({
	colIndexes,
	rankCol,
	rows,
}: {
	colIndexes: number[];
	rankCol: number | undefined;
	rows: DataTableRow<MetadataType>[];
}): DataTableCell[][] => {
	const candidatesByCol = colIndexes.map((colIndex) => {
		// Ranks are numbers up to the number of rows
		if (colIndex === rankCol) {
			return [rows.length];
		}

		return (
			rows
				.map((row) => row.data[colIndex])
				// A message spanning the whole row isn't content of this column
				.filter(
					(cell) =>
						!(cell !== null && typeof cell === "object" && cell.colSpanToEnd),
				)
				.map((cell) => ({ cell, estimate: getWidthEstimate(cell) }))
				.sort((a, b) => b.estimate - a.estimate)
				.slice(0, NUM_CANDIDATES)
				.map(({ cell }) => cell)
		);
	});

	const numSizerRows = Math.max(
		0,
		...candidatesByCol.map((candidates) => candidates.length),
	);
	const sizerRows: DataTableCell[][] = [];
	for (let i = 0; i < numSizerRows; i++) {
		sizerRows.push(candidatesByCol.map((candidates) => candidates[i]));
	}

	return sizerRows;
};

export const SizerRow = ({ data }: { data: DataTableCell[] }) => {
	const { showBulkSelectCheckboxes, showRowLabels } = use(DataTableContext);

	return (
		<tr aria-hidden className="datatable-sizer-row">
			{showBulkSelectCheckboxes ? <td /> : null}
			{showRowLabels ? <td /> : null}
			{data.map((cell, i) => {
				const isObject = cell !== null && typeof cell === "object";
				return (
					<td key={i} style={isObject ? cell.style : undefined}>
						<div>{isObject ? cell.value : cell}</div>
					</td>
				);
			})}
		</tr>
	);
};
