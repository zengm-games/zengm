import {
	type CSSProperties,
	type ReactNode,
	useId,
	useRef,
	useState,
} from "react";
import { Overlay, type OverlayProps, Popover } from "react-bootstrap";

// A popover that opens when its target is clicked and closes when you click elsewhere or press escape.
//
// This is like OverlayTrigger with rootClose, except that OverlayTrigger decides what counts as "elsewhere" by the DOM, which doesn't work for nested popovers. A popover (or modal) opened from inside this one is rendered in a portal, so in the DOM it's outside of this popover, and clicking it would close this one. Here, anything inside this popover in the React tree counts as inside, which includes portals, since React events propagate through them.
export const ClickPopover = ({
	children,
	header,
	maxWidth,
	onShow,
	placement = "auto",
	renderTarget,
}: {
	children: ReactNode;
	header?: ReactNode;
	// Overrides the default max width of popovers, like "none" to fit wide content
	maxWidth?: CSSProperties["maxWidth"];
	onShow?: () => void;
	placement?: OverlayProps["placement"];
	renderTarget: (props: { onClick: () => void }) => ReactNode;
}) => {
	const id = useId();
	const [show, setShow] = useState(false);
	const [target, setTarget] = useState<HTMLSpanElement | null>(null);

	// The most recent native event that passed through this popover in the React tree. Clicks and keyups first go through React's handlers and then reach the document listener that calls onHide, so onHide can check if its event came from inside.
	const insideEvent = useRef<Event | undefined>(undefined);
	const recordInsideEvent = (event: { nativeEvent: Event }) => {
		insideEvent.current = event.nativeEvent;
	};

	return (
		<>
			<span ref={setTarget}>
				{renderTarget({
					onClick: () => {
						if (!show) {
							onShow?.();
						}
						setShow(!show);
					},
				})}
			</span>
			<Overlay
				target={target}
				show={show}
				// With auto placement, flip is needed to pick a side. Otherwise, the popover always goes where requested.
				flip={placement.startsWith("auto")}
				placement={placement}
				rootClose
				onHide={(event) => {
					if (event !== insideEvent.current) {
						setShow(false);
					}
				}}
			>
				<Popover
					id={id}
					style={maxWidth !== undefined ? { maxWidth } : undefined}
					onClickCapture={recordInsideEvent}
					onKeyUpCapture={recordInsideEvent}
				>
					{header ? <Popover.Header as="h3">{header}</Popover.Header> : null}
					<Popover.Body>{children}</Popover.Body>
				</Popover>
			</Overlay>
		</>
	);
};
