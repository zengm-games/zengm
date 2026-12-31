import { type ReactNode, useState } from "react";
import type { ComponentProps } from "react";
import { ClickPopover } from "./ClickPopover.tsx";
import { Modal } from "./Modal.tsx";

export const ResponsivePopover = ({
	modalHeader,
	modalBody,
	onHide,
	pinnable,
	placement,
	popoverContent,
	popoverMaxWidth,
	popoverTitle,
	renderTarget,
	toggle,
}: {
	modalHeader: ReactNode;
	modalBody: ReactNode;
	onHide?: () => void;
	// Only for the popover, since a modal already stays open when clicking elsewhere, because it covers everything else
	pinnable?: boolean;
	placement?: ComponentProps<typeof ClickPopover>["placement"];
	popoverContent: ReactNode;
	popoverMaxWidth?: ComponentProps<typeof ClickPopover>["maxWidth"];
	popoverTitle?: ComponentProps<typeof ClickPopover>["title"];
	renderTarget: (props: { onClick?: () => void }) => ReactNode;
	// Called when opening. If this returns a promise, the popover/modal opens after it resolves.
	toggle?: () => void | Promise<void>;
}) => {
	const [showModal, setShowModal] = useState(false);

	if (window.mobile) {
		return (
			<>
				{renderTarget({
					onClick: async () => {
						await toggle?.();
						setShowModal(true);
					},
				})}
				<Modal
					centered
					show={showModal}
					onHide={() => {
						setShowModal(false);
						onHide?.();
					}}
				>
					<Modal.Header closeButton>
						{/* Wrapped because .modal-header is a flex container, which would make each part of the header a separate flex item and drop spaces between them */}
						<div>{modalHeader}</div>
					</Modal.Header>
					<Modal.Body>{modalBody}</Modal.Body>
				</Modal>
			</>
		);
	}

	return (
		<ClickPopover
			maxWidth={popoverMaxWidth}
			onHide={onHide}
			pinnable={pinnable}
			placement={placement}
			onShow={toggle}
			renderTarget={renderTarget}
			title={popoverTitle}
		>
			{popoverContent}
		</ClickPopover>
	);
};
