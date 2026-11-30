import { useMemo } from "react";
import { sanitize } from "../util/sanitize.ts";

export const SafeHtml = ({ dirty }: { dirty: string }) => {
	// Sanitizing is slow enough to matter when a page with many of these re-renders, like the news on the dashboard during a sim
	const html = useMemo(() => ({ __html: sanitize(dirty) }), [dirty]);

	return <span dangerouslySetInnerHTML={html} />;
};

// DOMParser creates an inert document, so scripts don't run and resources don't load, even for unsanitized input
const htmlToText = (html: string) => {
	return new DOMParser().parseFromString(html, "text/html").body.textContent;
};

// Sorts and searches by the text content. To sort by something better, override sortValue in the returned object.
export const wrappedSafeHtml = (dirty: string) => {
	const text = htmlToText(dirty);

	return {
		value: <SafeHtml dirty={dirty} />,
		searchValue: text,
		sortValue: text,
	};
};
