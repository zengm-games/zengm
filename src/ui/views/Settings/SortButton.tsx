import { useId } from "react";
import { Dropdown } from "react-bootstrap";
import type { PLAYER_BIO_INFO_SORT_DEFAULT } from "./PlayerBioInfo.tsx";
import { safeLocalStorage } from "../../util/safeLocalStorage.ts";

type SortDirection = "asc" | "desc";

// Sort a list by name or by weight (frequency in the code)
export const SortButton = <NameField extends string>({
	nameField,
	nameLabel,
	storageKey,
	onClick,
}: {
	nameField: NameField;
	nameLabel: string;

	// Player bio info sorts are remembered in localStorage, since they are used to sort lists when they are first shown
	storageKey?: keyof typeof PLAYER_BIO_INFO_SORT_DEFAULT;

	onClick: (field: NameField | "frequency", direction: SortDirection) => void;
}) => {
	const id = useId();

	const handleClick = (
		field: NameField | "frequency",
		direction: SortDirection,
	) => {
		if (storageKey) {
			let prev;
			try {
				const temp = safeLocalStorage.getItem("playerBioInfoSort");
				if (temp) {
					prev = JSON.parse(temp);
				}
			} catch {}

			if (!prev) {
				prev = {};
			}

			prev[storageKey] = [field, direction];
			safeLocalStorage.setItem("playerBioInfoSort", JSON.stringify(prev));
		}

		onClick(field, direction);
	};

	return (
		<Dropdown>
			<Dropdown.Toggle
				className="btn-light-bordered btn-light-bordered-group-right"
				variant="foo"
				id={id}
			>
				Sort
			</Dropdown.Toggle>

			<Dropdown.Menu>
				<Dropdown.Item
					onClick={() => {
						handleClick(nameField, "asc");
					}}
				>
					{nameLabel} (asc)
				</Dropdown.Item>
				<Dropdown.Item
					onClick={() => {
						handleClick(nameField, "desc");
					}}
				>
					{nameLabel} (desc)
				</Dropdown.Item>
				<Dropdown.Item
					onClick={() => {
						handleClick("frequency", "asc");
					}}
				>
					Weight (asc)
				</Dropdown.Item>
				<Dropdown.Item
					onClick={() => {
						handleClick("frequency", "desc");
					}}
				>
					Weight (desc)
				</Dropdown.Item>
			</Dropdown.Menu>
		</Dropdown>
	);
};
