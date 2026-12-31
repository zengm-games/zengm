import {
	type CSSProperties,
	type ReactNode,
	type RefObject,
	useCallback,
	useEffect,
	useId,
	useRef,
	useState,
} from "react";
import clsx from "clsx";
import { Overlay, type OverlayProps, Popover } from "react-bootstrap";
import type { OverlayInjectedProps } from "react-bootstrap/Overlay";
import { useDraggable } from "../hooks/useDraggable.ts";

// Popper only repositions on scroll and resize events, so when the content changes size while open (like data loading, or switching to wider content), the popover would stay where it was positioned for the old size, and then jump to the right place when closing. So also reposition whenever the popover changes size.
const RepositioningPopover = ({
	elementRef,
	popper,
	ref,
	...props
}: OverlayInjectedProps & {
	children: ReactNode;
	elementRef: RefObject<HTMLElement | null>;
	id: string;
	onClickCapture: (event: { nativeEvent: Event }) => void;
}) => {
	const [element, setElement] = useState<HTMLElement | null>(null);

	useEffect(() => {
		if (!element) {
			return;
		}

		const observer = new ResizeObserver(() => {
			popper.scheduleUpdate?.();
		});
		observer.observe(element);
		return () => {
			observer.disconnect();
		};
	}, [element, popper]);

	const mergedRef = useCallback(
		(node: HTMLElement | null) => {
			setElement(node);
			elementRef.current = node;
			ref(node);
		},
		[elementRef, ref],
	);

	return <Popover {...props} ref={mergedRef} popper={popper} />;
};

// A popover for a target in a fixed container (like the navbar) needs to be fixed too. Otherwise it scrolls with the page while its target stays put, and only jumps back when Popper handles the scroll event, after the scrolled frame was already drawn. Other targets scroll with the page, so they need the default absolute positioning, for the same reason.
const getPositioningStrategy = (target: HTMLElement) => {
	for (
		let element: HTMLElement | null = target;
		element;
		element = element.parentElement
	) {
		if (getComputedStyle(element).position === "fixed") {
			return "fixed";
		}
	}
	return "absolute";
};

const PinButton = ({
	pinned,
	onClick,
}: {
	pinned: boolean;
	onClick: () => void;
}) => {
	const title = pinned ? "Unpin" : "Pin (stay open when clicking elsewhere)";
	return (
		<button
			type="button"
			className={clsx(
				"btn btn-link ms-2 p-0 lh-1",
				!pinned && "text-body-secondary",
			)}
			title={title}
			aria-label={title}
			aria-pressed={pinned}
			onClick={onClick}
		>
			<span className="glyphicon glyphicon-pushpin" />
		</button>
	);
};

// Open popovers, most recent last. Escape closes only the most recent one, wherever the focus is, like stacked modals.
const openPopovers: string[] = [];

// Every open popover gets the same escape keyup. Once the most recent one closes, it may leave openPopovers before the others check it, so they also need to know the keyup was already used.
let usedEscape: Event | undefined;

// A popover that opens when its target is clicked and closes when you click elsewhere or press escape. If it's pinnable, it has a button to keep it open when clicking elsewhere, until it's closed some other way. While pinned, it can be dragged around by its title row.
//
// This is like OverlayTrigger with rootClose, except that OverlayTrigger decides what counts as "elsewhere" by the DOM, which doesn't work for nested popovers. A popover (or modal) opened from inside this one is rendered in a portal, so in the DOM it's outside of this popover, and clicking it would close this one. Here, anything inside this popover in the React tree counts as inside, which includes portals, since React events propagate through them.
export const ClickPopover = ({
	children,
	header,
	maxWidth,
	onHide,
	onShow,
	pinnable,
	placement = "auto",
	renderTarget,
	title,
}: {
	children: ReactNode;
	// A separate header section, like for help text
	header?: ReactNode;
	// Overrides the default max width of popovers, like "none" to fit wide content
	maxWidth?: CSSProperties["maxWidth"];
	onHide?: () => void;
	// If this returns a promise (like for loading data), the popover is shown after it resolves, so it's positioned for its real content rather than for a loading placeholder of a different size
	onShow?: () => void | Promise<void>;
	pinnable?: boolean;
	placement?: OverlayProps["placement"];
	renderTarget: (props: { onClick: () => void }) => ReactNode;
	// Bold text at the top of the body, next to the pin button if pinnable, so they don't overlap
	title?: ReactNode;
}) => {
	const id = useId();
	const [show, setShow] = useState(false);
	const [pinned, setPinned] = useState(false);
	const [target, setTarget] = useState<HTMLSpanElement | null>(null);
	const [strategy, setStrategy] = useState<"absolute" | "fixed">("absolute");

	const popoverRef = useRef<HTMLElement | null>(null);
	const drag = useDraggable({ elementRef: popoverRef, enabled: pinned });

	// Unpinned and back next to its target when closed, so it opens like normal next time
	const hide = () => {
		setShow(false);
		setPinned(false);
		drag.reset();
		onHide?.();
	};

	// Ignore clicks while waiting for onShow
	const opening = useRef(false);

	// The most recent click that passed through this popover in the React tree. Clicks first go through React's handlers and then reach the document listener that calls onHide, so onHide can check if its click came from inside.
	const insideClick = useRef<Event | undefined>(undefined);

	useEffect(() => {
		if (!show) {
			return;
		}
		openPopovers.push(id);
		return () => {
			openPopovers.splice(openPopovers.indexOf(id), 1);
		};
	}, [id, show]);

	return (
		<>
			<span ref={setTarget}>
				{renderTarget({
					onClick: async () => {
						if (show) {
							hide();
							return;
						}

						if (opening.current) {
							return;
						}
						opening.current = true;
						try {
							await onShow?.();
						} finally {
							opening.current = false;
						}
						// Checked when opening rather than when rendering, since it depends on the DOM
						if (target) {
							setStrategy(getPositioningStrategy(target));
						}
						setShow(true);
					},
				})}
			</span>
			<Overlay
				target={target}
				show={show}
				// With auto placement, flip is needed to pick a side. Otherwise, the popover always goes where requested.
				flip={placement.startsWith("auto")}
				placement={placement}
				popperConfig={{ strategy }}
				rootClose
				onHide={(event) => {
					if (event.type === "keyup") {
						if (event !== usedEscape && openPopovers.at(-1) === id) {
							usedEscape = event;
							hide();
						}
					} else if (!pinned && event !== insideClick.current) {
						hide();
					}
				}}
			>
				{(overlayProps) => (
					<RepositioningPopover
						{...overlayProps}
						// Once dragged, it's wherever it was dragged rather than next to its target, so the arrow wouldn't point at anything
						arrowProps={
							drag.position
								? {
										...overlayProps.arrowProps,
										style: {
											...overlayProps.arrowProps.style,
											display: "none",
										},
									}
								: overlayProps.arrowProps
						}
						elementRef={popoverRef}
						id={id}
						style={{
							...overlayProps.style,
							maxWidth,
							// Overrides the position from Popper, which still updates but is ignored. Each side is set separately like Popper does, rather than with the inset shorthand, because when React removes a shorthand it also clears the longhands Popper set.
							...(drag.position
								? {
										position: "fixed",
										top: 0,
										right: "auto",
										bottom: "auto",
										left: 0,
										transform: `translate(${drag.position.x}px, ${drag.position.y}px)`,
									}
								: undefined),
						}}
						onClickCapture={(event) => {
							insideClick.current = event.nativeEvent;
						}}
					>
						{header ? <Popover.Header as="h3">{header}</Popover.Header> : null}
						<Popover.Body>
							{title !== undefined || pinnable ? (
								<div
									className="d-flex align-items-start mb-2"
									{...drag.handleProps}
								>
									<b className="me-auto">{title}</b>
									{pinnable ? (
										<PinButton
											pinned={pinned}
											onClick={() => {
												// Unpinning puts it back next to its target
												if (pinned) {
													drag.reset();
												}
												setPinned(!pinned);
											}}
										/>
									) : null}
								</div>
							) : null}
							{children}
						</Popover.Body>
					</RepositioningPopover>
				)}
			</Overlay>
		</>
	);
};
