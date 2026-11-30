// DataTable cell for a link whose text is also its sort and search value
export const wrappedLink = (
	href: string,
	text: string | number | undefined,
) => {
	return {
		value: <a href={href}>{text}</a>,
		searchValue: text,
		sortValue: text,
	};
};
