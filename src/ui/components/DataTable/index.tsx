import clsx, { type ClassValue } from "clsx";
import { csvFormatRows } from "d3-dsv";
import {
	type SyntheticEvent,
	type ReactNode,
	useRef,
	type CSSProperties,
	useImperativeHandle,
	useMemo,
	type RefCallback,
} from "react";
import Controls from "./Controls.tsx";
import CustomizeColumns from "./CustomizeColumns.tsx";
import { Footer, type FooterRow } from "./Footer.tsx";
import Header from "./Header.tsx";
import Info from "./Info.tsx";
import Row from "./Row.tsx";
import { SizerRow, useSizerRows } from "./SizerRows.tsx";
import Pagination from "./Pagination.tsx";
import PerPage from "./PerPage.tsx";
import getSearchVal from "./getSearchVal.tsx";
import getSortVal from "./getSortVal.tsx";
import { ResponsiveTableWrapper } from "../ResponsiveTableWrapper.tsx";
import { helpers } from "../../util/helpers.ts";
import { useViewData } from "../../util/viewManager.tsx";
import type { Col, SortOrder, SuperCol } from "../../../common/types.ts";

export type { Col, SuperCol };
import { arrayMove } from "@dnd-kit/sortable";
import updateSortBys, { type SortEvent } from "./updateSortBys.ts";
import { useStickyXX } from "./useStickyXX.ts";
import { useDataTableState } from "./useDataTableState.ts";
import { processRows } from "./processRows.ts";
import { useBulkSelectRows, type SelectedRows } from "./useBulkSelectRows.ts";
import { BulkActions, type BulkAction } from "./BulkActions.tsx";
import {
	DraggableRow,
	getId,
	MyDragOverlay,
	SortableContextWrappers,
	type DisableRow,
	type HighlightHandle,
} from "./sortableRows.tsx";
import { DataTableContext } from "./contexts.ts";
import { useStickyTableHeader } from "./useStickyTableHeader.ts";
import { downloadFile } from "../../util/downloadFile.ts";
import { safeLocalStorage } from "../../util/safeLocalStorage.ts";
import { getColAlignClass } from "../../util/getColAlignClass.ts";

export type SortBy = [number, SortOrder];

type Season = number | "career";

type MetadataByType = {
	league: {
		type: "league";
		lid: number;
	};
	player: {
		type: "player";
		pid: number;
		season:
			| Season
			| {
					// Use this to specify different seasons for different actions
					compare?: Season;
					export?: Season;
					default: Season;
			  };
		playoffs: "playoffs" | "regularSeason" | "combined";
	};
	row: {
		type: "row";
	};
};

// undefined means no metadata
export type MetadataType = keyof MetadataByType | undefined;

export type DataTableRowMetadata<
	Type extends MetadataType = NonNullable<MetadataType>,
> = Type extends keyof MetadataByType ? MetadataByType[Type] : undefined;

export type DataTablePrimitive = string | number | boolean | null | undefined;

// undefined means no value - sorted below everything else for number sortType (see getSortVal), and "" for searching
export type DataTableSortSearchValue = string | number | undefined;

type DataTableCellCommon = {
	classNames?: ClassValue;
	exportValue?: string | number;
	header?: boolean;
	style?: CSSProperties;
	title?: string;
	colSpanToEnd?: boolean; // Maybe dangerous unless disableSort
	// Approximate width of the rendered content in characters, if that is much more than the length of searchValue (like a player name with labels after it). Used to find the widest cells in a column, see SizerRows.
	widthEstimate?: number;
};

// A React element can't be sorted/searched directly, so sortValue/searchValue are required - use undefined for cells that should not be sortable/searchable, like buttons.
export type DataTableWrappedCell = DataTableCellCommon & {
	value: ReactNode;
	searchValue: DataTableSortSearchValue;
	sortValue: DataTableSortSearchValue;
};

// A primitive value can be used directly for sorting/searching, so sortValue/searchValue are optional overrides.
export type DataTableCell =
	| DataTablePrimitive
	| (DataTableCellCommon & {
			value: DataTablePrimitive;
			searchValue?: DataTableSortSearchValue;
			sortValue?: DataTableSortSearchValue;
	  })
	| DataTableWrappedCell;

// Type is the type of metadata in this row, or undefined (the default) for no metadata. All rows in a table must have the same type, although some rows having no metadata is fine (such as drafted players during draft).
export type DataTableRow<Type extends MetadataType = undefined> = {
	key: number | string;
	data: DataTableCell[];
	classNames?:
		| ClassValue
		| ((args: {
				isDragged: boolean;
				isFiltered: boolean;
				sortBys: SortBy[] | undefined;
		  }) => ClassValue);
	metadata?: DataTableRowMetadata<Type>;
	rowLabel?: ReactNode;
};

export type StickyCols = 0 | 1 | 2 | 3;

export type DataTableHandle = {
	setFilters: (filters: string[], enableFilters: boolean) => void;
	getEnableFilters: () => boolean;
	getFilters: () => string[];
};

// What to show above the table. full: search, filters, and the menu, plus page controls if pagination is enabled. menu: just the menu. none: nothing, other than the title if there is one.
export type Controls = "full" | "menu" | "none";

// Pagination needs the page controls, so it's only allowed with the full controls
type ControlsProps =
	| {
			controls?: "full";
			pagination?: boolean;
	  }
	| {
			controls: Exclude<Controls, "full">;
			pagination?: never;
	  };

// Type is inferred only from rows, and then NoInfer means everything else has to match that
export type Props<Type extends MetadataType = undefined> = {
	className?: string;
	classNameWrapper?: string;
	clickable?: boolean;
	cols: Col[];
	defaultSort: SortBy | "disableSort";
	disableSettingsCache?: boolean;
	defaultStickyCols?: StickyCols;
	extraBulkActions?: BulkAction<NoInfer<Type>>[];
	footer?: FooterRow | FooterRow[];
	hideHeader?: boolean;
	name: string;
	// By default, a table is only as wide as its content (up to 100%, then it scrolls). Set this to stretch it to 100% width.
	fluid?: boolean;
	rankCol?: number;
	ref?: RefCallback<DataTableHandle>;
	rows: DataTableRow<Type>[];
	showRowLabels?: boolean;
	small?: boolean;
	// Lets the user drag rows into a manual order. That order can't be combined with sorting, searching, filtering, or pagination, so those are all disabled regardless of the other props.
	sortableRows?: {
		disableRow?: DisableRow;
		highlightHandle?: HighlightHandle;
		onChange: (a: { oldIndex: number; newIndex: number }) => void;
		onSwap: (index1: number, index2: number) => void;
	};
	stickyHeader?: boolean;
	striped?: boolean;
	style?: CSSProperties;
	superCols?: SuperCol[];
	title?: ReactNode;

	// Pass this to control selectedRows from outside of this component (like if you want to have a button external to the table that does something with selected players). Otherwise, leave this undefined.
	controlledSelectedRows?: SelectedRows<NoInfer<Type>>;
	alwaysShowBulkSelectRows?: boolean; // Often used along with controlledSelectedRows,
	disableBulkSelectKeys?: Set<DataTableRow["key"]>;
} & ControlsProps;

export const DataTable = <Type extends MetadataType = undefined>({
	alwaysShowBulkSelectRows,
	className,
	classNameWrapper,
	clickable = true,
	cols,
	controlledSelectedRows,
	controls: controlsProp = "full",
	defaultSort: defaultSortProp,
	defaultStickyCols = 0,
	disableBulkSelectKeys,
	disableSettingsCache,
	extraBulkActions,
	footer,
	hideHeader,
	fluid,
	name,
	pagination: paginationProp,
	rankCol,
	ref,
	rows,
	showRowLabels,
	small,
	sortableRows,
	stickyHeader,
	striped,
	style,
	superCols,
	title,
}: Props<Type>) => {
	const controls =
		sortableRows && controlsProp === "full" ? "menu" : controlsProp;
	const defaultSort = sortableRows ? "disableSort" : defaultSortProp;
	const pagination = !sortableRows && paginationProp;

	const { state, setStatePartial, resetState } = useDataTableState({
		cols,
		defaultSort,
		defaultStickyCols,
		disableSettingsCache,
		controls,
		name,
	});

	const {
		bulkSelectRows,
		metadataType,
		selectedRows,
		showBulkSelectCheckboxes,
		toggleBulkSelectRows,
	} = useBulkSelectRows({
		alwaysShowBulkSelectRows,
		controlledSelectedRows,
		rows,
	});

	const handleColClick = (event: SortEvent, i: number) => {
		if (state.sortBys !== undefined) {
			const sortBys = updateSortBys({
				cols,
				event,
				i,
				prevSortBys: state.sortBys,
			});

			state.settingsCache.set("DataTableSort", sortBys);
			setStatePartial({
				currentPage: 1,
				sortBys,
			});
		}
	};

	const handleBulkSelectRows = () => {
		toggleBulkSelectRows();
	};

	const handleExportCSV = () => {
		const colOrderFiltered = state.colOrder.filter(
			({ hidden, colIndex }) => !hidden && cols[colIndex],
		);
		const columns = colOrderFiltered.map(({ colIndex }) => cols[colIndex]!);
		const colNames = columns.map((col) => col.title);
		const processedRows = processRows({
			cols,
			rankCol,
			rows,
			state,
		}).map((row) =>
			row.data.map((value, i) => {
				if (
					value !== null &&
					typeof value === "object" &&
					value.exportValue !== undefined
				) {
					return String(value.exportValue);
				}
				const sortType = columns[i]!.sortType;
				if (sortType === "number") {
					const sortVal = getSortVal(value, sortType);
					return sortVal === undefined ? "" : String(sortVal);
				}
				return getSearchVal(value);
			}),
		);
		const output = csvFormatRows([colNames, ...processedRows]);
		downloadFile(`${name}.csv`, output, "text/csv");
	};

	const handleResetTable = () => {
		state.settingsCache.clear("DataTableColOrder");
		state.settingsCache.clear("DataTableFilters");
		state.settingsCache.clear("DataTableSort");
		state.settingsCache.clear("DataTableStickyCols");

		resetState({
			cols,
			defaultSort,
			defaultStickyCols,
			disableSettingsCache,
			controls,
			name,
		});

		if (bulkSelectRows) {
			toggleBulkSelectRows();
		}
	};

	const handleSelectColumns = () => {
		setStatePartial({
			showSelectColumnsModal: true,
		});
	};

	const handleToggleFilters = () => {
		// Remove filter cache if hiding, add filter cache if displaying
		if (state.enableFilters) {
			state.settingsCache.clear("DataTableFilters");
		} else {
			state.settingsCache.set("DataTableFilters", state.filters);
		}

		setStatePartial({
			enableFilters: !state.enableFilters,
		});
	};

	const handleFilterUpdate = (
		event: SyntheticEvent<HTMLInputElement>,
		i: number,
	) => {
		const filters = helpers.deepCopy(state.filters);

		filters[i] = event.currentTarget.value;
		setStatePartial({
			currentPage: 1,
			filters,
		});
		state.settingsCache.set("DataTableFilters", filters);
	};

	const handlePagination = (newPage: number) => {
		if (newPage !== state.currentPage) {
			setStatePartial({
				currentPage: newPage,
			});
		}
	};

	const handlePerPage = (perPage: number) => {
		if (perPage !== state.perPage) {
			safeLocalStorage.setItem("perPage", String(perPage));
			setStatePartial({
				currentPage: 1,
				perPage,
			});
		}
	};

	const handleSearch = (event: SyntheticEvent<HTMLInputElement>) => {
		setStatePartial({
			currentPage: 1,
			searchText: event.currentTarget.value,
		});
	};

	// If name changes, it means this is a whole new table and it has a different state (example: Player Stats switching between regular and advanced stats).
	// If colOrder does not match cols, need to run reconciliation code in loadStateFromCache (example: current vs past seasons in League Finances).
	if (
		name !== state.prevName ||
		cols.length > state.colOrder.length ||
		state.controls !== controls
	) {
		resetState({
			cols,
			defaultSort,
			defaultStickyCols,
			disableSettingsCache,
			controls,
			name,
		});
	}

	useImperativeHandle(ref, () => {
		return {
			setFilters(filters: string[], enableFilters: boolean) {
				state.settingsCache.set("DataTableFilters", filters);
				setStatePartial({
					enableFilters,
					filters,
				});
			},
			getEnableFilters() {
				return state.enableFilters;
			},
			getFilters() {
				return state.filters;
			},
		};
	}, [
		setStatePartial,
		state.enableFilters,
		state.filters,
		state.settingsCache,
	]);

	const processedRows = processRows({
		cols,
		rankCol,
		rows,
		state,
	});
	const numRowsFiltered = processedRows.length;
	const numPages = Math.max(1, Math.ceil(numRowsFiltered / state.perPage));
	const currentPage = Math.min(state.currentPage, numPages);
	const start = 1 + (currentPage - 1) * state.perPage;
	let end = start + state.perPage - 1;

	if (end > processedRows.length) {
		end = processedRows.length;
	}

	const processedRowsPage = pagination
		? processedRows.slice(start - 1, end)
		: processedRows;

	const colOrderFiltered = state.colOrder.filter(
		({ hidden, colIndex }) => !hidden && cols[colIndex],
	);

	const sizerColIndexes = useMemo(
		() =>
			state.colOrder
				.filter(({ hidden, colIndex }) => !hidden && cols[colIndex])
				.map(({ colIndex }) => colIndex),
		[cols, state.colOrder],
	);

	// Widths of removed rows are kept until the user goes to another page (or the same page again) or this becomes a different table, but not when the page is refreshed, like after signing a player
	const navigationId = useViewData((viewData) => viewData.navigationId);

	// Based on all rows, not just the filtered ones, so column widths don't change while searching
	const { hasPrevCells, sizerRows: allSizerRows } = useSizerRows({
		colIndexes: sizerColIndexes,
		rankCol,
		resetKey: `${navigationId}-${name}`,
		rows,
	});

	// Only needed when some cells in the sizer rows are not rendered. sortableRows has no pagination or filtering.
	const sizerRows =
		!sortableRows && (processedRowsPage.length < rows.length || hasPrevCells)
			? allSizerRows
			: [];

	const highlightCols =
		state.sortBys === undefined
			? []
			: state.sortBys
					.map((sortBy) => sortBy[0])
					.map((i) =>
						colOrderFiltered.findIndex(({ colIndex }) => {
							if (colIndex !== i) {
								return false;
							}

							// Make sure sortSequence is not an empty array - same code is in Header
							const sortSequence = cols[colIndex]!.sortSequence;
							if (sortSequence && sortSequence.length === 0) {
								return false;
							}

							return true;
						}),
					);

	const dataTableContext = {
		clickable,
		colAlignClasses: colOrderFiltered.map(({ colIndex }) =>
			getColAlignClass(cols[colIndex]!),
		),
		disableBulkSelectKeys,
		isFiltered: processedRows.length !== rows.length,
		highlightCols,
		selectedRows,
		showRowLabels,
		showBulkSelectCheckboxes,
		sortBys: state.sortBys,
	};

	const { stickyClass, stickyCols, tableRef } = useStickyXX(
		state.stickyCols,
		showBulkSelectCheckboxes,
	);

	const wrapperRef = useRef<HTMLDivElement>(null);
	const responsiveTableWrapperRef = useRef<HTMLDivElement>(null);
	const availableSpaceRef = useRef<HTMLDivElement>(null);

	useStickyTableHeader({
		className,
		containerRef: responsiveTableWrapperRef,
		stickyHeader,
		tableRef,
	});

	const table = (
		<DataTableContext value={dataTableContext}>
			<table
				className={clsx(
					"table table-hover",
					{
						"table-sm": small !== false,
						"table-striped": striped !== false,
						"table-borderless": striped !== false,
					},
					stickyClass,
				)}
				ref={tableRef}
			>
				{hideHeader ? null : (
					<Header
						bulkSelectProps={{
							disableBulkSelectKeys,
							filteredRows: processedRows,
							filteredRowsPage: processedRowsPage,
							selectedRows,
						}}
						colOrder={colOrderFiltered}
						cols={cols}
						enableFilters={state.enableFilters}
						filters={state.filters}
						handleColClick={handleColClick}
						handleFilterUpdate={handleFilterUpdate}
						showBulkSelectCheckboxes={showBulkSelectCheckboxes}
						showRowLabels={showRowLabels}
						sortable={!!sortableRows}
						sortBys={state.sortBys}
						superCols={superCols}
					/>
				)}
				<tbody>
					{processedRowsPage.map((row) => {
						if (sortableRows) {
							return <DraggableRow key={row.key} id={getId(row)} row={row} />;
						}

						return <Row key={row.key} row={row} />;
					})}
					{sizerRows.map((data, i) => (
						<SizerRow key={i} data={data} />
					))}
				</tbody>
				{sortableRows ? <MyDragOverlay /> : null}
				<Footer
					colOrder={colOrderFiltered}
					footer={footer}
					stickyCols={stickyCols}
				/>
			</table>
		</DataTableContext>
	);

	return (
		<>
			<CustomizeColumns
				cols={cols}
				colOrder={state.colOrder}
				hasSuperCols={!!superCols}
				show={state.showSelectColumnsModal}
				onHide={() => {
					setStatePartial({
						showSelectColumnsModal: false,
					});
				}}
				onReset={() => {
					const newOrder = cols.map((col, i) => ({
						colIndex: i,
					}));
					setStatePartial({
						colOrder: newOrder,
						stickyCols: defaultStickyCols,
					});
					state.settingsCache.set("DataTableColOrder", newOrder);
					state.settingsCache.clear("DataTableStickyCols");
				}}
				onChange={({ oldIndex, newIndex }) => {
					const newOrder = arrayMove(state.colOrder, oldIndex, newIndex);
					setStatePartial({
						colOrder: newOrder,
					});
					state.settingsCache.set("DataTableColOrder", newOrder);
				}}
				onToggleHidden={(i: number) => () => {
					const newOrder = [...state.colOrder];
					if (newOrder[i]) {
						newOrder[i] = {
							...newOrder[i],
						};
						if (newOrder[i].hidden) {
							delete newOrder[i].hidden;
						} else {
							newOrder[i].hidden = true;
						}
						setStatePartial({
							colOrder: newOrder,
						});
						state.settingsCache.set("DataTableColOrder", newOrder);
					}
				}}
				onChangeStickyCols={(stickyCols) => {
					setStatePartial({
						stickyCols,
					});
					state.settingsCache.set("DataTableStickyCols", stickyCols);
				}}
				stickyCols={state.stickyCols}
			/>
			<div className={className} ref={availableSpaceRef} style={style}>
				<div
					className={clsx({
						"d-inline-block mw-100": !fluid,
					})}
				>
					{controls !== "none" || title ? (
						<div
							className="d-flex align-items-end"
							style={{
								// minHeight rather than height allows title to expanad this, like on player profile pages for the tabs above stat tables
								minHeight: 35,
							}}
							ref={wrapperRef}
						>
							{bulkSelectRows ? (
								<BulkActions
									extraActions={extraBulkActions}
									hasTitle={title !== undefined}
									controls={controls}
									metadataType={metadataType}
									name={name}
									selectedRows={selectedRows}
									wrapperRef={wrapperRef}
								/>
							) : pagination ? (
								<PerPage onChange={handlePerPage} value={state.perPage} />
							) : null}
							{title ? (
								<div
									className={clsx(
										"d-flex align-items-center",
										bulkSelectRows ? "ms-2" : undefined,
									)}
									style={{
										// Allow long titles to wrap rather than overflow the flex row
										minWidth: 0,
									}}
								>
									{title}
								</div>
							) : null}
							{controls !== "none" ? (
								<Controls
									alwaysShowBulkSelectRows={!!alwaysShowBulkSelectRows}
									bulkSelectRows={bulkSelectRows}
									enableFilters={state.enableFilters}
									metadataType={metadataType}
									name={name}
									onBulkSelectRows={handleBulkSelectRows}
									onExportCSV={handleExportCSV}
									onResetTable={handleResetTable}
									onSearch={handleSearch}
									onSelectColumns={handleSelectColumns}
									onToggleFilters={handleToggleFilters}
									searchText={state.searchText}
									showSearchAndFilters={controls === "full"}
								/>
							) : null}
						</div>
					) : null}
					<ResponsiveTableWrapper
						className={clsx(
							classNameWrapper,
							pagination ? "fix-margin-pagination" : null,
						)}
						// If nonfluid, the wrapper's width depends on the table, because of d-inline-block
						availableSpaceRef={fluid ? undefined : availableSpaceRef}
						nonfluid={!fluid}
						ref={responsiveTableWrapperRef}
					>
						{sortableRows ? (
							<SortableContextWrappers
								{...sortableRows}
								renderRow={(renderRowProps) => {
									const row = renderRowProps.row;
									return (
										<Row
											key={row.key}
											row={row}
											sortableRows={renderRowProps}
										/>
									);
								}}
								rows={rows}
								tableRef={tableRef}
							>
								{table}
							</SortableContextWrappers>
						) : (
							table
						)}
					</ResponsiveTableWrapper>
					{pagination ? (
						<div className="d-flex align-items-center">
							<Info
								end={end}
								numRows={numRowsFiltered}
								numRowsUnfiltered={rows.length}
								start={start}
							/>
							<Pagination
								currentPage={currentPage}
								numRows={numRowsFiltered}
								onClick={handlePagination}
								perPage={state.perPage}
							/>
						</div>
					) : null}
				</div>
			</div>
		</>
	);
};
