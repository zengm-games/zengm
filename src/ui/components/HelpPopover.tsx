import clsx from "clsx";
import type { ReactNode } from "react";
import { ClickPopover } from "./ClickPopover.tsx";

export const HelpPopover = ({
	children,
	className,
	style,
	title,
}: {
	children: ReactNode;
	className?: string;
	style?: {
		[key: string]: number | string;
	};
	title?: string;
}) => {
	return (
		<ClickPopover
			header={title}
			renderTarget={({ onClick }) => (
				<button
					type="button"
					className={clsx(
						className,
						"icon-button glyphicon glyphicon-question-sign help-icon",
					)}
					style={style}
					aria-label={title ? `Help: ${title}` : "Help"}
					onClick={onClick}
				/>
			)}
		>
			{children}
		</ClickPopover>
	);
};
