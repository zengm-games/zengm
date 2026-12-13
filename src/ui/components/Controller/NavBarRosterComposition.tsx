import { useState } from "react";
import { Nav } from "react-bootstrap";
import type { RosterComposition as RosterCompositionType } from "../../../common/types.ts";
import { toWorker } from "../../util/toWorker.ts";
import {
	getRankKeyTitle,
	RosterCompositionBody,
	RosterCompositionTitle,
} from "../RosterComposition.tsx";
import { ResponsivePopover } from "../ResponsivePopover.tsx";

// The user's roster composition, available from anywhere. Loaded when opened rather than kept up to date, since it's expensive to compute.
export const NavBarRosterComposition = () => {
	const [rosterComposition, setRosterComposition] = useState<
		RosterCompositionType | undefined
	>();

	// Position (or rating in basketball) whose details are shown instead of the list
	const [selectedKey, setSelectedKey] = useState<string | undefined>();

	// Called before opening, so it opens with the data already loaded
	const loadData = async () => {
		const newRosterComposition = await toWorker(
			"main",
			"getRosterComposition",
			undefined,
		);
		setSelectedKey(undefined);
		setRosterComposition(newRosterComposition);
	};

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
					placement="bottom"
					popoverContent={
						<>
							<b className="d-block mb-2">{title}</b>
							{body}
						</>
					}
					popoverMaxWidth="none"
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
					toggle={loadData}
				/>
			</Nav.Item>
		</Nav>
	);
};
