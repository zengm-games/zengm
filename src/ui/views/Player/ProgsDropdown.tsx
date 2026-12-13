import clsx from "clsx";
import { Dropdown } from "react-bootstrap";
import { toWorker } from "../../util/toWorker.ts";
import { useAction } from "../../util/useAction.ts";

// God Mode button on the player page, allowing this season's progs to be rerolled or cleared
export const ProgsDropdown = ({
	className,
	pid,
}: {
	className?: string;
	pid: number;
}) => {
	const { busy, run } = useAction();

	const changeProgs = (type: "reroll" | "clear") =>
		run(() => toWorker("main", "changeProgs", { pid, type }));

	return (
		<Dropdown className={clsx("d-inline-block align-middle", className)}>
			<Dropdown.Toggle
				className="btn-god-mode btn-sm"
				disabled={busy}
				id="player-progs-dropdown"
				title="Change progs"
				variant="no-class"
			>
				{/* Just the arrow on small screens, otherwise the ratings overview header can overflow */}
				<span className="d-none d-md-inline">Progs</span>
			</Dropdown.Toggle>
			<Dropdown.Menu>
				<Dropdown.Item onClick={() => changeProgs("reroll")}>
					Reroll progs
				</Dropdown.Item>
				<Dropdown.Item onClick={() => changeProgs("clear")}>
					Clear progs
				</Dropdown.Item>
			</Dropdown.Menu>
		</Dropdown>
	);
};
