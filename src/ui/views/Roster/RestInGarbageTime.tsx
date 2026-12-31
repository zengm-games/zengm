import { useId } from "react";
import { bySport } from "../../../common/sportFunctions.ts";
import { HelpPopover } from "../../components/HelpPopover.tsx";
import { toWorker } from "../../util/toWorker.ts";

const label = bySport({
	baseball: "Save top relievers in garbage time",
	basketball: "Rest players in garbage time",
	football: "Rest starters in garbage time",
	hockey: "Roll all lines in garbage time",
});

const description = bySport({
	baseball:
		"your top relievers will be saved for closer games, and other relievers may pitch longer stretches",
	basketball:
		"your starters and key reserves will play less, and the end of your bench will play more",
	football: "your backups will replace your starters",
	hockey: "your 3rd and 4th lines will play as much as your top lines",
});

export const RestInGarbageTime = ({
	t,
}: {
	t: {
		tid: number;
		restInGarbageTime: boolean;
	};
}) => {
	const id = useId();

	return (
		<div className="d-flex align-items-center">
			<div className="form-check form-switch mb-0">
				<input
					className="form-check-input"
					type="checkbox"
					checked={t.restInGarbageTime}
					id={id}
					onChange={async () => {
						await toWorker("main", "updateRestInGarbageTime", {
							tid: t.tid,
							restInGarbageTime: !t.restInGarbageTime,
						});
					}}
				/>
				<label className="form-check-label" htmlFor={id}>
					{label}
				</label>
			</div>
			<HelpPopover className="ms-1" title="Garbage time">
				<p>
					When enabled and the score is very lopsided late in a game,{" "}
					{description}.
				</p>
			</HelpPopover>
		</div>
	);
};
