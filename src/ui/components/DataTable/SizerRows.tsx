import { use } from "react";
import { DataTableContext } from "./contexts.ts";
import getSearchVal from "./getSearchVal.tsx";
import type { DataTableCell, DataTableRow, MetadataType } from "./index.tsx";

// With pagination or filtering, only some rows are rendered, so column widths would change as you page through the table or as its data changes. To prevent that, the cells most likely to be the widest in each column (from all rows) are rendered in hidden zero height rows at the bottom of the table, so the browser sizes each column to fit the widest content on any page.

// Text length is only an estimate of rendered width, so use the top few cells in each column, rather than just the longest
const NUM_CANDIDATES = 3;

const getWidthEstimate = (cell: DataTableCell) => {
	if (cell !== null && typeof cell === "object") {
		// A message spanning the whole row isn't content of this column
		if (cell.colSpanToEnd) {
			return -1;
		}

		if (cell.widthText !== undefined) {
			return cell.widthText.length;
		}
	}

	return getSearchVal(cell).length;
};

// rows should already be in display column order, like the output of processRows
export const getSizerRows = (
	rows: DataTableRow<MetadataType>[],
): DataTableCell[][] => {
	const numCols = rows[0]?.data.length ?? 0;

	const sizerRows: DataTableCell[][] = [];
	for (let i = 0; i < NUM_CANDIDATES; i++) {
		sizerRows.push([]);
	}

	for (let j = 0; j < numCols; j++) {
		// Sorted by estimate, descending
		const candidates: { cell: DataTableCell; estimate: number }[] = [];

		for (const row of rows) {
			const cell = row.data[j];
			const estimate = getWidthEstimate(cell);
			if (estimate < 0) {
				continue;
			}

			if (candidates.length === NUM_CANDIDATES) {
				if (estimate <= candidates.at(-1)!.estimate) {
					continue;
				}
				candidates.pop();
			}

			const index = candidates.findIndex(
				(candidate) => estimate > candidate.estimate,
			);
			candidates.splice(index === -1 ? candidates.length : index, 0, {
				cell,
				estimate,
			});
		}

		for (let i = 0; i < NUM_CANDIDATES; i++) {
			sizerRows[i]![j] = candidates[i]?.cell;
		}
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
