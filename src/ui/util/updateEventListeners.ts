import { createNanoEvents } from "nanoevents";
import type { UpdateEvents } from "../../common/types.ts";

// For UI outside of the current page, like the navbar, that shows data which needs to stay up to date. The current page gets update events through viewManager instead.
const emitter = createNanoEvents<{
	updateEvents: (updateEvents: UpdateEvents) => void;
}>();

// Returns a function to unsubscribe
export const subscribeToUpdateEvents = (
	listener: (updateEvents: UpdateEvents) => void,
) => emitter.on("updateEvents", listener);

export const emitUpdateEvents = (updateEvents: UpdateEvents) => {
	if (updateEvents.length > 0) {
		emitter.emit("updateEvents", updateEvents);
	}
};
