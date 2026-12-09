import { useState } from "react";
import { orderBy } from "../../../common/utils.ts";
import { helpers } from "../../util/helpers.ts";
import { useLocal } from "../../util/local.ts";
import { showNotification } from "../../util/showNotification.ts";
import { toWorker } from "../../util/toWorker.ts";
import { useAction } from "../../util/useAction.ts";

export const ChangeProgs = ({ godMode }: { godMode: boolean }) => {
	const { busy, run } = useAction();
	const { teamInfoCache } = useLocal(["teamInfoCache"]);

	// "all" or a tid
	const [team, setTeam] = useState("all");

	const teams = orderBy(
		teamInfoCache.map((t, tid) => ({ ...t, tid })).filter((t) => !t.disabled),
		["region", "name"],
	);

	const changeProgs = (type: "reroll" | "clear") =>
		run(async () => {
			const numPlayers = await toWorker("main", "changeProgsBulk", {
				tid: team === "all" ? undefined : Number.parseInt(team),
				type,
			});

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
				This affects all active players on the selected team except rookies (and
				other players with no ratings last season), players with locked ratings,
				and players whose ratings declined due to an injury this season.
			</p>

			<div className="d-flex gap-2">
				<select
					className="form-select w-auto"
					disabled={busy || !godMode}
					onChange={(event) => {
						setTeam(event.target.value);
					}}
					value={team}
				>
					<option value="all">All Teams</option>
					{teams.map((t) => (
						<option key={t.tid} value={t.tid}>
							{t.region} {t.name}
						</option>
					))}
				</select>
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
