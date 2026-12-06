import { useEffect, useLayoutEffect, type RefObject } from "react";

// Set in light.scss, where it increases at larger screen sizes
export const TABLE_PADDING_VAR = "--table-cell-padding-x-sm";

// Keep in sync with the smallest value of TABLE_PADDING_VAR in light.scss
const MIN_PADDING = 4;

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

	const maxPadding = Number.parseFloat(
		getComputedStyle(document.documentElement).getPropertyValue(
			TABLE_PADDING_VAR,
		),
	);

	// Measure the smallest width of the table with the max padding, since the table only scrolls if that doesn't fit. For most tables this is the same as the full width, since cells don't wrap, but some columns have wrapping text like notes. This is the same no matter what padding is currently set, so the result doesn't depend on the previous result. Nothing is painted in between, since this is synchronous.
	table.style.setProperty(TABLE_PADDING_VAR, `${maxPadding}px`);
	const prevWidth = table.style.width;
	table.style.width = "min-content";
	const tableWidth = table.offsetWidth;

	// For a nonfluid wrapper, this is the table width if the table fits, otherwise the max width of the wrapper
	const availableWidth = wrapper.clientWidth;
	table.style.width = prevWidth;

	let padding = maxPadding;
	if (tableWidth > availableWidth) {
		// Reduce padding just enough to fit, if possible
		const numCols = getNumCols(table);
		const minTableWidth = tableWidth - 2 * numCols * (maxPadding - MIN_PADDING);
		const extraPadding = Math.floor(
			(availableWidth - minTableWidth) / (2 * numCols),
		);
		padding = Math.min(
			maxPadding,
			Math.max(MIN_PADDING, MIN_PADDING + extraPadding),
		);
	}

	table.style.setProperty(TABLE_PADDING_VAR, `${padding}px`);
};

// Extra padding in table cells is only used when it doesn't make the table wider than the screen, because then it's not worth it - it would just mean more horizontal scrolling. This is particularly important when zoomed in, which is like a smaller screen.
export const useFitTablePadding = (
	wrapperRef: RefObject<HTMLDivElement | null>,
) => {
	// Every render, since the table contents may have changed. Before paint, so the padding never visibly jumps.
	useLayoutEffect(() => {
		if (wrapperRef.current) {
			fitTablePadding(wrapperRef.current);
		}
	});

	// When the available space changes, like resizing the window or zooming. The window resize event is also needed because the max padding depends on the screen size, and a wrapper that fits its table doesn't change size if the table still fits. In the next frame, because changing the size of the observed element in a ResizeObserver callback causes a "ResizeObserver loop" error.
	useEffect(() => {
		const wrapper = wrapperRef.current;
		if (!wrapper) {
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

		const observer = new ResizeObserver(scheduleFit);
		observer.observe(wrapper);
		window.addEventListener("resize", scheduleFit);

		return () => {
			observer.disconnect();
			window.removeEventListener("resize", scheduleFit);
			if (frame !== undefined) {
				cancelAnimationFrame(frame);
			}
		};
	}, [wrapperRef]);
};
