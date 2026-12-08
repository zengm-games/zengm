import { useEffect, useLayoutEffect, type RefObject } from "react";
import { MAIN_CONTENT_ID } from "../util/mainContent.ts";

// Set in light.scss, where it increases at larger screen sizes. That's for tables not in ResponsiveTableWrapper - tables in it override it with as much padding as fits, between MIN_PADDING and MAX_PADDING.
export const TABLE_PADDING_VAR = "--table-cell-padding-x-sm";

// Keep in sync with the smallest value of TABLE_PADDING_VAR in light.scss
const MIN_PADDING = 4;

// Same as the largest value of TABLE_PADDING_VAR in light.scss, but it doesn't need to be
const MAX_PADDING = 8;

// Each column has padding on both sides. Columns are counted from the row with the most of them, since some rows have cells spanning multiple columns.
const getNumCols = (table: HTMLTableElement) => {
	let numCols = 0;
	for (const row of table.rows) {
		let numColsRow = 0;
		for (const cell of row.cells) {
			numColsRow += cell.colSpan;
		}
		numCols = Math.max(numCols, numColsRow);
	}
	return numCols;
};

const fitTablePadding = (wrapper: HTMLDivElement) => {
	const table = wrapper.querySelector("table");
	if (!table) {
		return;
	}

	// Measure the smallest width of the table with the max padding, since the table only scrolls if that doesn't fit. For most tables this is the same as the full width, since cells don't wrap, but some columns have wrapping text like notes. This is the same no matter what padding is currently set, so the result doesn't depend on the previous result. Nothing is painted in between, since this is synchronous.
	table.style.setProperty(TABLE_PADDING_VAR, `${MAX_PADDING}px`);
	table.style.width = "min-content";
	const tableWidth = table.offsetWidth;

	// For a nonfluid wrapper, this is the table width if the table fits, otherwise the max width of the wrapper
	const availableWidth = wrapper.clientWidth;

	const fits = tableWidth <= availableWidth;

	// If it doesn't fit, fill the available width, like a fluid table. Padding is reduced to a whole number of pixels, so this spreads the leftover space over the columns, rather than leaving a gap after the last column. Otherwise, the width from CSS. Pixels rather than 100%, because a nonfluid wrapper's width depends on the table, so 100% would just be the width of the table with reduced padding.
	table.style.width = fits ? "" : `${availableWidth}px`;

	let padding = MAX_PADDING;
	if (!fits) {
		// Reduce padding just enough to fit, if possible
		const numCols = getNumCols(table);
		const minTableWidth =
			tableWidth - 2 * numCols * (MAX_PADDING - MIN_PADDING);
		const extraPadding = Math.floor(
			(availableWidth - minTableWidth) / (2 * numCols),
		);
		padding = Math.min(
			MAX_PADDING,
			Math.max(MIN_PADDING, MIN_PADDING + extraPadding),
		);
	}

	table.style.setProperty(TABLE_PADDING_VAR, `${padding}px`);
};

// Extra padding in table cells is only used when it doesn't make the table wider than the available space, because then it's not worth it - it would just mean more horizontal scrolling. This handles small screens and zooming in (which is like a smaller screen), so unlike tables outside ResponsiveTableWrapper, the max padding doesn't depend on the screen size.
export const useFitTablePadding = ({
	availableSpaceRef,
	wrapperRef,
}: {
	// Element whose width is the space available to the table. Usually this is the wrapper, but not if the wrapper's width depends on the table, because then it doesn't grow when more space becomes available after the padding is reduced.
	availableSpaceRef: RefObject<HTMLElement | null>;

	// Scroll container of the table
	wrapperRef: RefObject<HTMLDivElement | null>;
}) => {
	// Every render, since the table contents may have changed. Before paint, so the padding never visibly jumps.
	useLayoutEffect(() => {
		if (wrapperRef.current) {
			fitTablePadding(wrapperRef.current);
		}
	});

	// When the available space changes. In the next frame, because changing the size of the observed element in a ResizeObserver callback causes a "ResizeObserver loop" error.
	useEffect(() => {
		const availableSpace = availableSpaceRef.current;
		const wrapper = wrapperRef.current;
		if (!availableSpace || !wrapper) {
			return;
		}

		let frame: number | undefined;
		const scheduleFit = () => {
			if (frame === undefined) {
				frame = requestAnimationFrame(() => {
					frame = undefined;
					fitTablePadding(wrapper);
				});
			}
		};

		// Only width matters. Height changes are common, like whenever the content of the page changes, and refitting every table on the page each time would be wasteful.
		const prevWidths = new Map<Element, number>();
		const observer = new ResizeObserver((entries) => {
			let widthChanged = false;
			for (const entry of entries) {
				const width = entry.contentRect.width;
				if (prevWidths.get(entry.target) !== width) {
					prevWidths.set(entry.target, width);
					widthChanged = true;
				}
			}
			if (widthChanged) {
				scheduleFit();
			}
		});

		// availableSpace handles local layout changes, like a hidden table being shown. The main content handles anything that affects the whole page, like resizing the window, zooming, or opening/closing the sidebar. That is also covered by availableSpace, unless it is inside something whose width depends on its contents, which can't be ruled out for every possible layout.
		observer.observe(availableSpace);
		const mainContent = document.getElementById(MAIN_CONTENT_ID);
		if (mainContent) {
			observer.observe(mainContent);
		}

		return () => {
			observer.disconnect();
			if (frame !== undefined) {
				cancelAnimationFrame(frame);
			}
		};
	}, [availableSpaceRef, wrapperRef]);
};
