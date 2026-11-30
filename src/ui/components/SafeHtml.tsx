import { useMemo } from "react";
import { sanitize } from "../util/sanitize.ts";
import type { DataTableSortSearchValue } from "./DataTable/index.tsx";

export const SafeHtml = ({ dirty }: { dirty: string }) => {
	// Sanitizing is slow enough to matter when a page with many of these re-renders, like the news on the dashboard during a sim
	const html = useMemo(() => ({ __html: sanitize(dirty) }), [dirty]);

	return <span dangerouslySetInnerHTML={html} />;
};

// DOMParser creates an inert document, so scripts don't run and resources don't load, even for unsanitized input
const htmlToText = (html: string) => {
	return new DOMParser().parseFromString(html, "text/html").body.textContent;
};

// Sorts by the text content by default, but options.sortValue can override that when there is something better to sort by. It's in an object so that an override of undefined (no value) is distinct from no override.
export const wrappedSafeHtml = (
	dirty: string,
	options?: {
		sortValue: DataTableSortSearchValue;
	},
) => {
	const text = htmlToText(dirty);

	return {
		value: <SafeHtml dirty={dirty} />,
		searchValue: text,
		sortValue: options !== undefined ? options.sortValue : text,
	};
};
