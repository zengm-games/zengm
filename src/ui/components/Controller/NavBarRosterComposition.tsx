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

	const loadData = async () => {
		setSelectedKey(undefined);
		setRosterComposition(undefined);
		setRosterComposition(
			await toWorker("main", "getRosterComposition", undefined),
		);
	};

	const body = rosterComposition ? (
		<RosterCompositionBody
			rosterComposition={rosterComposition}
			selectedKey={selectedKey}
			onSelect={setSelectedKey}
		/>
	) : (
		<div>Loading...</div>
	);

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
							className="nav-link"
							title="Roster composition"
							aria-label="Roster composition"
							onClick={onClick}
						>
							<span className="glyphicon glyphicon-th-list" />
						</button>
					)}
					toggle={() => {
						void loadData();
					}}
				/>
			</Nav.Item>
		</Nav>
	);
};
