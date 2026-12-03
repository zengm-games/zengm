import { useId } from "react";
import { Dropdown } from "react-bootstrap";
import type { PLAYER_BIO_INFO_SORT_DEFAULT } from "./PlayerBioInfo.tsx";
import { safeLocalStorage } from "../../util/safeLocalStorage.ts";

type PlayerBioInfoSortDefault = typeof PLAYER_BIO_INFO_SORT_DEFAULT;

// Player bio info sorts are remembered in localStorage, since that's used to sort lists when they are first shown. Jersey numbers are always shown sorted by number, so nothing to remember
export type SortType = keyof PlayerBioInfoSortDefault | "jerseyNumbers";

type SortField<Type extends SortType> =
	Type extends keyof PlayerBioInfoSortDefault
		? PlayerBioInfoSortDefault[Type][0]
		: "name" | "frequency";
type SortDirection = "asc" | "desc";

// Field and label for sorting by name
const NAME_KEYS = {
	colleges: ["name", "Name"],
	countries: ["country", "Country"],
	jerseyNumbers: ["name", "Number"],
	names: ["name", "Name"],
} as const;

const SortButton = <Type extends SortType>({
	onClick,
	type,
}: {
	onClick: (field: SortField<Type>, direction: SortDirection) => void;
	type: Type;
}) => {
	const [nameKey, nameLabel] = NAME_KEYS[type] as readonly [
		SortField<Type>,
		string,
	];

	const id = useId();

	const handleClick = (field: SortField<Type>, direction: SortDirection) => {
		if (type !== "jerseyNumbers") {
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

			prev[type] = [field, direction];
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
						handleClick(nameKey, "asc");
					}}
				>
					{nameLabel} (asc)
				</Dropdown.Item>
				<Dropdown.Item
					onClick={() => {
						handleClick(nameKey, "desc");
					}}
				>
					{nameLabel} (desc)
				</Dropdown.Item>
				<Dropdown.Item
					onClick={() => {
						handleClick("frequency" as SortField<Type>, "asc");
					}}
				>
					Weight (asc)
				</Dropdown.Item>
				<Dropdown.Item
					onClick={() => {
						handleClick("frequency" as SortField<Type>, "desc");
					}}
				>
					Weight (desc)
				</Dropdown.Item>
			</Dropdown.Menu>
		</Dropdown>
	);
};

export default SortButton;
