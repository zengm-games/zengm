import {
	type CSSProperties,
	type DragEvent as ReactDragEvent,
	type PointerEvent as ReactPointerEvent,
	type RefObject,
	useEffect,
	useRef,
	useState,
} from "react";

type Position = {
	x: number;
	y: number;
};

// How far the pointer needs to move before it's a drag rather than a click, so clicking buttons in the handle still works
const DRAG_THRESHOLD = 4;

// Keeps the element on screen. If it's bigger than the screen, its top left corner stays visible.
const clampToViewport = (position: Position, element: HTMLElement) => {
	const { width, height } = element.getBoundingClientRect();
	return {
		x: Math.max(0, Math.min(position.x, window.innerWidth - width)),
		y: Math.max(0, Math.min(position.y, window.innerHeight - height)),
	};
};

// Drag an element around the screen by a handle. position is the element's top left corner in viewport coordinates, or undefined until it's dragged, so the element can stay wherever it's normally positioned until then.
export const useDraggable = ({
	elementRef,
	enabled,
}: {
	elementRef: RefObject<HTMLElement | null>;
	enabled: boolean;
}) => {
	const [position, setPosition] = useState<Position | undefined>();

	// Removes the listeners of a drag in progress
	const stopDrag = useRef<(() => void) | undefined>(undefined);
	useEffect(() => {
		return () => {
			stopDrag.current?.();
		};
	}, []);

	const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
		const element = elementRef.current;
		if (!enabled || !element || event.button !== 0) {
			return;
		}

		stopDrag.current?.();

		const start = { x: event.clientX, y: event.clientY };
		const rect = element.getBoundingClientRect();
		const pointerId = event.pointerId;
		let dragging = false;

		const onPointerMove = (moveEvent: PointerEvent) => {
			if (moveEvent.pointerId !== pointerId) {
				return;
			}
			const dx = moveEvent.clientX - start.x;
			const dy = moveEvent.clientY - start.y;
			if (!dragging && Math.hypot(dx, dy) < DRAG_THRESHOLD) {
				return;
			}
			dragging = true;
			setPosition(
				clampToViewport({ x: rect.left + dx, y: rect.top + dy }, element),
			);
		};

		// A drag that ends over a button in the handle shouldn't also click it
		const onClick = (clickEvent: MouseEvent) => {
			clickEvent.stopPropagation();
			clickEvent.preventDefault();
		};

		const onPointerUp = (upEvent: PointerEvent) => {
			if (upEvent.pointerId !== pointerId) {
				return;
			}
			if (dragging) {
				window.addEventListener("click", onClick, {
					capture: true,
					once: true,
				});
				// If no click follows (like when the pointer moved off the element), don't swallow some later click
				setTimeout(() => {
					window.removeEventListener("click", onClick, { capture: true });
				});
			}
			stop();
		};

		const stop = () => {
			window.removeEventListener("pointermove", onPointerMove);
			window.removeEventListener("pointerup", onPointerUp);
			window.removeEventListener("pointercancel", onPointerUp);
			stopDrag.current = undefined;
		};

		window.addEventListener("pointermove", onPointerMove);
		window.addEventListener("pointerup", onPointerUp);
		window.addEventListener("pointercancel", onPointerUp);
		stopDrag.current = stop;
	};

	const handleStyle: CSSProperties | undefined = enabled
		? {
				cursor: "move",
				// Otherwise touch moves scroll the page rather than drag
				touchAction: "none",
				userSelect: "none",
			}
		: undefined;

	// If text in the handle is selected, the browser would start dragging that text instead, which cancels the pointer events
	const onDragStart = (event: ReactDragEvent<HTMLElement>) => {
		if (enabled) {
			event.preventDefault();
		}
	};

	return {
		handleProps: { onDragStart, onPointerDown, style: handleStyle },
		position,
		reset: () => {
			stopDrag.current?.();
			setPosition(undefined);
		},
	};
};
