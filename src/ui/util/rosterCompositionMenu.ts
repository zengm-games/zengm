import { createNanoEvents } from "nanoevents";

// Lets the current page toggle the roster composition menu in the navbar, which is in a separate part of the UI and manages its own state
const emitter = createNanoEvents<{
	toggle: () => void;
}>();

// Returns a function to unsubscribe
export const subscribeToToggleRosterCompositionMenu = (listener: () => void) =>
	emitter.on("toggle", listener);

export const toggleRosterCompositionMenu = () => {
	emitter.emit("toggle");
};
