import { use, useMemo, useState } from "react";
import { DataTableContext } from "./contexts.ts";
import getSearchVal from "./getSearchVal.tsx";
import type { DataTableCell, DataTableRow, MetadataType } from "./index.tsx";

// With pagination or filtering, only some rows are rendered, so column widths would change as you page through the table or as its data changes. To prevent that, the cells most likely to be the widest in each column (from all rows) are rendered in hidden zero height rows at the bottom of the table, so the browser sizes each column to fit the widest content on any page.
//
// The widest cells are also kept when they are no longer in the data, until resetKey changes. That's so a column doesn't shrink when its widest row is removed, like by signing a free agent, which would move everything to the right of that column, such as the buttons the user is clicking.

// Text length is only an estimate of rendered width, so use the top few cells in each column, rather than just the longest
const NUM_CANDIDATES = 3;

type Candidate = {
	cell: DataTableCell;
	estimate: number;

	// Cells with the same id render the same, so only one of them is needed
	id: string;
};

// Keys are column indexes in the data
type CandidatesByCol = Map<number, Candidate[]>;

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

const getCandidate = (cell: DataTableCell): Candidate => {
	const estimate = getWidthEstimate(cell);
	return {
		cell,
		estimate,
		id: `${estimate}:${getSearchVal(cell)}`,
	};
};

// colIndexes are the displayed columns, in display order
const getCandidatesByCol = ({
	colIndexes,
	prevCandidatesByCol,
	rankCol,
	rows,
}: {
	colIndexes: number[];
	prevCandidatesByCol: CandidatesByCol | undefined;
	rankCol: number | undefined;
	rows: DataTableRow<MetadataType>[];
}) => {
	const candidatesByCol: CandidatesByCol = new Map();

	// Whether any candidate is not from the current rows, so the sizer rows are needed even if all rows are rendered
	let hasPrevCells = false;

	for (const colIndex of colIndexes) {
		const cells =
			colIndex === rankCol
				? // Ranks are numbers up to the number of rows
					[rows.length]
				: rows
						.map((row) => row.data[colIndex])
						// A message spanning the whole row isn't content of this column
						.filter(
							(cell) =>
								!(
									cell !== null &&
									typeof cell === "object" &&
									cell.colSpanToEnd
								),
						);

		const currentCandidates = cells.map(getCandidate);
		const currentIds = new Set(
			currentCandidates.map((candidate) => candidate.id),
		);

		// Sort is stable, so for cells with the same id, the current one is used
		const candidates = [
			...currentCandidates,
			...(prevCandidatesByCol?.get(colIndex) ?? []),
		].sort((a, b) => b.estimate - a.estimate);

		const ids = new Set<string>();
		const uniqueCandidates = [];
		for (const candidate of candidates) {
			if (!ids.has(candidate.id)) {
				ids.add(candidate.id);
				uniqueCandidates.push(candidate);
				if (uniqueCandidates.length >= NUM_CANDIDATES) {
					break;
				}
			}
		}

		candidatesByCol.set(colIndex, uniqueCandidates);
		if (uniqueCandidates.some((candidate) => !currentIds.has(candidate.id))) {
			hasPrevCells = true;
		}
	}

	return { candidatesByCol, hasPrevCells };
};

const sameCandidates = (a: CandidatesByCol, b: CandidatesByCol) => {
	if (a.size !== b.size) {
		return false;
	}

	for (const [colIndex, candidatesA] of a) {
		const candidatesB = b.get(colIndex);
		if (
			!candidatesB ||
			candidatesA.length !== candidatesB.length ||
			candidatesA.some((candidate, i) => candidate.id !== candidatesB[i]!.id)
		) {
			return false;
		}
	}

	return true;
};

export const useSizerRows = ({
	colIndexes,
	rankCol,
	resetKey,
	rows,
}: {
	colIndexes: number[];
	rankCol: number | undefined;

	// When this changes, widths of cells no longer in rows are forgotten
	resetKey: string;

	rows: DataTableRow<MetadataType>[];
}) => {
	const [prev, setPrev] = useState(() => ({
		candidatesByCol: getCandidatesByCol({
			colIndexes,
			prevCandidatesByCol: undefined,
			rankCol,
			rows,
		}).candidatesByCol,
		resetKey,
	}));

	// Memoized because it doesn't depend on searching, sorting, or the current page
	const { candidatesByCol, hasPrevCells } = useMemo(
		() =>
			getCandidatesByCol({
				colIndexes,
				prevCandidatesByCol:
					prev.resetKey === resetKey ? prev.candidatesByCol : undefined,
				rankCol,
				rows,
			}),
		[colIndexes, prev, rankCol, resetKey, rows],
	);

	// Usually the candidates are the same as last time, since they only change if there is a new widest cell or a reset, so this rarely renders again
	if (
		prev.resetKey !== resetKey ||
		!sameCandidates(prev.candidatesByCol, candidatesByCol)
	) {
		setPrev({ candidatesByCol, resetKey });
	}

	const sizerRows = useMemo(() => {
		const candidatesByColArray = [...candidatesByCol.values()];
		const numSizerRows = Math.max(
			0,
			...candidatesByColArray.map((candidates) => candidates.length),
		);
		const result: DataTableCell[][] = [];
		for (let i = 0; i < numSizerRows; i++) {
			result.push(
				candidatesByColArray.map((candidates) => candidates[i]?.cell),
			);
		}
		return result;
	}, [candidatesByCol]);

	return { hasPrevCells, sizerRows };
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
