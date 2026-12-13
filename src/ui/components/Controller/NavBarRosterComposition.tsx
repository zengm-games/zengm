import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Nav } from "react-bootstrap";
import type {
	RosterComposition as RosterCompositionType,
	UpdateEvent,
} from "../../../common/types.ts";
import { subscribeToUpdateEvents } from "../../util/updateEventListeners.ts";
import { toWorker } from "../../util/toWorker.ts";
import {
	getRankKeyTitle,
	RosterCompositionBody,
	RosterCompositionTitle,
} from "../RosterComposition.tsx";
import { ResponsivePopover } from "../ResponsivePopover.tsx";

// Anything that can change any team's players, their ratings or injuries, or which team is the user's. Like on the Roster and Depth Chart pages.
const RELOAD_EVENTS = new Set<UpdateEvent>([
	"firstRun",
	"gameAttributes",
	"gameSim",
	"newPhase",
	"playerMovement",
	"team",
]);

// The user's roster composition, available from anywhere. Only loaded while open, since it's expensive to compute. It can stay open while playing, especially when pinned, so it's reloaded after updates then.
export const NavBarRosterComposition = () => {
	const [rosterComposition, setRosterComposition] = useState<
		RosterCompositionType | undefined
	>();
	const [open, setOpen] = useState(false);

	// Position (or rating in basketball) whose details are shown instead of the list
	const [selectedKey, setSelectedKey] = useState<string | undefined>();

	// Incremented by each load, so if loads overlap, an older one finishing last doesn't replace newer data
	const loadCount = useRef(0);
	const loadData = async () => {
		loadCount.current += 1;
		const thisLoad = loadCount.current;
		const newRosterComposition = await toWorker(
			"main",
			"getRosterComposition",
			undefined,
		);
		if (thisLoad === loadCount.current) {
			setRosterComposition(newRosterComposition);
		}
	};

	// Called before opening, so it opens with the data already loaded
	const onOpen = async () => {
		await loadData();
		setSelectedKey(undefined);
		setOpen(true);
	};

	const onUpdateEvents = useEffectEvent((updateEvents: UpdateEvent[]) => {
		if (updateEvents.some((updateEvent) => RELOAD_EVENTS.has(updateEvent))) {
			void loadData();
		}
	});

	useEffect(() => {
		if (!open) {
			return;
		}
		return subscribeToUpdateEvents(onUpdateEvents);
	}, [open]);

	// rosterComposition is only undefined if the user's team doesn't exist
	let body = null;
	if (rosterComposition) {
		body = (
			<RosterCompositionBody
				rosterComposition={rosterComposition}
				selectedKey={selectedKey}
				onSelect={setSelectedKey}
			/>
		);
	}

	const title =
		selectedKey === undefined ? (
			<RosterCompositionTitle />
		) : (
			getRankKeyTitle(selectedKey)
		);

	return (
		<Nav navbar>
			<Nav.Item>
				<ResponsivePopover
					modalHeader={title}
					modalBody={body}
					onHide={() => {
						setOpen(false);
					}}
					pinnable
					placement="bottom"
					popoverContent={body}
					popoverMaxWidth="none"
					popoverTitle={title}
					renderTarget={({ onClick }) => (
						<button
							type="button"
							className="nav-link px-2"
							title="Roster composition"
							aria-label="Roster composition"
							onClick={onClick}
						>
							<span className="glyphicon glyphicon-th-list" />
						</button>
					)}
					toggle={onOpen}
				/>
			</Nav.Item>
		</Nav>
	);
};
