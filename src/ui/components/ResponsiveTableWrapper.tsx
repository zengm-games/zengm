import clsx from "clsx";
import {
	useRef,
	type CSSProperties,
	type ReactNode,
	type RefObject,
} from "react";
import { useFitTablePadding } from "../hooks/useFitTablePadding.ts";

// This used to be needed to handle event propagation for touch events, when SideBar was swipeable. Now it scrolls wide tables horizontally, and fits the table cell padding to the available width.
export const ResponsiveTableWrapper = ({
	className,
	children,
	nonfluid,
	ref,
	style,
}: {
	className?: string | null;
	children: ReactNode;
	nonfluid?: boolean;
	ref?: RefObject<HTMLDivElement | null>;
	style?: CSSProperties;
}) => {
	const internalRef = useRef<HTMLDivElement>(null);
	const wrapperRef = ref ?? internalRef;
	useFitTablePadding(wrapperRef);

	return (
		<div
			className={clsx(
				"table-responsive small-scrollbar",
				{
					"table-nonfluid": nonfluid,
				},
				className,
			)}
			ref={wrapperRef}
			style={style}
		>
			{children}
		</div>
	);
};
