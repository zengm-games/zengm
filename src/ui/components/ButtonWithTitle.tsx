import type { ComponentProps } from "react";

// Bootstrap sets pointer-events: none on disabled buttons, so a title on a disabled button never shows. In that case, put the title on a wrapper element instead.
export const ButtonWithTitle = ({
	title,
	...props
}: ComponentProps<"button">) => {
	if (props.disabled && title !== undefined) {
		return (
			<span className="d-inline-block" title={title}>
				<button {...props} />
			</span>
		);
	}

	return <button {...props} title={title} />;
};
