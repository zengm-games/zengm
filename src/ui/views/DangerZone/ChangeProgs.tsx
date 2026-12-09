import { helpers } from "../../util/helpers.ts";
import { showNotification } from "../../util/showNotification.ts";
import { toWorker } from "../../util/toWorker.ts";
import { useAction } from "../../util/useAction.ts";

export const ChangeProgs = ({ godMode }: { godMode: boolean }) => {
	const { busy, run } = useAction();

	const changeProgs = (type: "reroll" | "clear") =>
		run(async () => {
			const numPlayers = await toWorker("main", "changeProgsAll", type);

			showNotification({
				text: `${type === "reroll" ? "Rerolled" : "Cleared"} progs for ${numPlayers} ${helpers.plural("player", numPlayers)}.`,
				type: "info",
			});
		});

	return (
		<>
			<h2>Reroll or clear progs</h2>

			<p>
				"Reroll" will re-run player ratings progressions from this past
				offseason. "Clear" will remove any ratings changes since last season.
			</p>

			<p>
				This affects all active players except rookies (or other players with no
				ratings last season), players with locked ratings, and players whose
				ratings declined due to an injury this season.
			</p>

			<div className="d-flex gap-2">
				<button
					type="button"
					className="btn btn-god-mode"
					disabled={busy || !godMode}
					onClick={() => changeProgs("reroll")}
				>
					Reroll progs
				</button>
				<button
					type="button"
					className="btn btn-god-mode"
					disabled={busy || !godMode}
					onClick={() => changeProgs("clear")}
				>
					Clear progs
				</button>
			</div>
		</>
	);
};
