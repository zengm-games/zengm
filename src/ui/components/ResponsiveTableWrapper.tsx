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
	availableSpaceRef,
	nonfluid,
	ref,
	style,
}: {
	className?: string | null;
	children: ReactNode;

	// Element whose width is the space available to the table, if it's not the wrapper, see useFitTablePadding
	availableSpaceRef?: RefObject<HTMLElement | null>;

	nonfluid?: boolean;
	ref?: RefObject<HTMLDivElement | null>;
	style?: CSSProperties;
}) => {
	const internalRef = useRef<HTMLDivElement>(null);
	const wrapperRef = ref ?? internalRef;
	useFitTablePadding({
		availableSpaceRef: availableSpaceRef ?? wrapperRef,
		wrapperRef,
	});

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
