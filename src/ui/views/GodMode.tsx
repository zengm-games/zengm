import clsx from "clsx";
import { useEffect, useState } from "react";
import useTitleBar from "../hooks/useTitleBar.tsx";
import { helpers } from "../util/helpers.ts";
import { toWorker } from "../util/toWorker.ts";
import { DAILY_SCHEDULE, PHASE, PHASE_TEXT } from "../../common/constants.ts";
import { LAYA_GM_PASS_EVERY_N_DAYS } from "../../common/layaGm.ts";
import { isSport } from "../../common/sportFunctions.ts";
import { useLocal } from "../util/local.ts";
import type { LayaLogResult } from "../../worker/core/gm/layaLog.ts";

const sourceBadge = (source: "laya" | "rules") =>
	source === "laya" ? (
		<span className="badge text-bg-success">laya</span>
	) : (
		<span className="badge text-bg-warning">rules</span>
	);

/**
 * Journal des decisions GM Laya (basket) : montre ce que les GM IA ont decide a
 * chaque passe, et les incidents (serveur muet). Le serveur Python garde l'audit
 * complet dans zengm2d/gm/data/gm-decisions.jsonl ; ici c'est la vue cote jeu.
 */
const LayaGmLogCard = () => {
	const [log, setLog] = useState<LayaLogResult>();

	const refresh = async () => {
		setLog(await toWorker("main", "getLayaGmLog", undefined));
	};

	useEffect(() => {
		void refresh();
	}, []);

	const passes = log?.passes ?? [];
	const notices = log?.notices ?? [];
	const latest = passes[0];
	const enabled = log?.enabled ?? false;

	return (
		<div className="card mt-3">
			<div className="card-body">
				<div className="d-flex align-items-center justify-content-between">
					<h3 className="card-title mb-0">Laya GM Decisions</h3>
					<button className="btn btn-sm btn-secondary" onClick={refresh}>
						Refresh
					</button>
				</div>

				<p className="card-text mt-2">
					Background decisions taken by the AI general managers (Laya layer).
					Strategy, trade focus, cap move and rotation are decided in batch
					every {LAYA_GM_PASS_EVERY_N_DAYS} sim days; <code>rules</code> means
					that team's decision was rejected and the built-in fallback was used
					instead. Decisions changing a team's strategy also appear in the news
					feed.
				</p>

				{!enabled ? (
					<p className="text-warning">
						The Laya GM layer is currently off (or no league is loaded). Enable
						the <a href={helpers.leagueUrl(["settings"])}>Laya GM Layer</a>{" "}
						setting to let AI GMs decide on their own.
					</p>
				) : null}

				{latest === undefined ? (
					<p className="text-body-secondary mb-0">
						No GM pass recorded yet in this session. Passes happen while
						simulating {PHASE_TEXT[PHASE.REGULAR_SEASON]} games - advance a few
						days and refresh.
					</p>
				) : (
					<>
						<p className="mb-1">
							<strong>Last pass:</strong> {latest.season} day {latest.day} (
							{helpers.upperCaseFirstLetter(latest.phaseText)}) - {latest.teams}{" "}
							AI teams evaluated, {latest.decisions.length} decisions applied at{" "}
							{new Date(latest.timestamp).toLocaleString()}
						</p>
						<div className="table-responsive">
							<table className="table table-sm table-striped mb-0">
								<thead>
									<tr>
										<th>Team</th>
										<th>Source</th>
										<th>Strategy</th>
										<th>Trade focus</th>
										<th>Cap move</th>
										<th>Rotation</th>
										<th>Note</th>
									</tr>
								</thead>
								<tbody>
									{latest.decisions.map((d) => (
										<tr key={d.tid}>
											<td>
												<a href={helpers.leagueUrl(["roster", d.abbrev])}>
													{d.abbrev}
												</a>
											</td>
											<td>{sourceBadge(d.source)}</td>
											<td>
												{d.strategy}
												{d.changedStrategy ? " (changed)" : ""}
											</td>
											<td>{d.tradeFocus}</td>
											<td>{d.capMove}</td>
											<td>{d.rotation}</td>
											<td className="text-body-secondary">{d.note ?? ""}</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>

						{passes.length > 1 ? (
							<details className="mt-2">
								<summary>
									Earlier passes ({passes.length - 1}) -{" "}
									{passes
										.slice(1)
										.map((p) => `${p.season} d${p.day}`)
										.join(", ")}
								</summary>
								<ul className="mt-2 mb-0">
									{passes.slice(1).map((p, i) => (
										<li key={`${p.timestamp}-${i}`}>
											Season {p.season}, day {p.day} (
											{helpers.upperCaseFirstLetter(p.phaseText)}) :{" "}
											{p.decisions.length}/{p.teams} decisions,{" "}
											{p.decisions.filter((d) => d.source === "rules").length}{" "}
											fallback(s)
										</li>
									))}
								</ul>
							</details>
						) : null}
					</>
				)}

				{notices.length > 0 ? (
					<div className="mt-2">
						<strong>Incidents</strong>
						<ul className="mb-0">
							{notices.map((n, i) => (
								<li key={`${n.timestamp}-${i}`} className="text-body-secondary">
									{new Date(n.timestamp).toLocaleTimeString()} - {n.text}
								</li>
							))}
						</ul>
					</div>
				) : null}
			</div>
		</div>
	);
};

const GodMode = () => {
	const { godMode } = useLocal(["godMode"]);

	useTitleBar({ title: "God Mode" });

	const handleGodModeToggle = async () => {
		const attrs: {
			godMode: boolean;
			godModeInPast?: true;
		} = { godMode: !godMode };

		if (attrs.godMode) {
			attrs.godModeInPast = true;
		}

		await toWorker("main", "updateGameAttributes", attrs);
	};
	return (
		<div style={{ maxWidth: 1100 }}>
			<p>
				God Mode is a collection of powerful customization features that give
				you more control over your league. These features show up in the UI in{" "}
				<span className="god-mode god-mode-text">purple</span>.
			</p>

			<p className="text-danger">
				If you enable God Mode within a league, you will not get credit for any{" "}
				<a href="/achievements">Achievements</a>. This persists even if you
				disable God Mode. You can only get Achievements in a league where God
				Mode has never been enabled.
			</p>

			<button
				className={clsx("btn btn-lg", godMode ? "btn-success" : "btn-god-mode")}
				onClick={handleGodModeToggle}
			>
				{godMode ? "Disable God Mode" : "Enable God Mode"}
			</button>

			<div className="card-group mt-3">
				<div className="card border-radius-bottom-sm-0">
					<div className="card-body">
						<h3 className="card-title">Advanced Settings</h3>
						<p className="card-text">
							Customize tons of settings at{" "}
							<a href={helpers.leagueUrl(["settings"])}>
								Tools &gt; League Settings
							</a>
							, and control your league even more at{" "}
							<a href={helpers.leagueUrl(["danger_zone"])}>
								Tools &gt; Danger Zone
							</a>
							.
						</p>
					</div>
				</div>
				<div className="card border-radius-bottom-sm-0">
					<div className="card-body">
						<h3 className="card-title">Customize Players</h3>
						<p className="card-text">
							Create custom players by going to{" "}
							<a href={helpers.leagueUrl(["customize_player"])}>
								Tools &gt; Create A Player
							</a>
							. You can also edit, delete, and clone existing players from their
							profile pages. Edit draft classes at{" "}
							<a href={helpers.leagueUrl(["draft_scouting"])}>
								Tools &gt; Draft &gt; Draft Scouting
							</a>
							. Import/export players between leagues at{" "}
							<a href={helpers.leagueUrl(["export_players"])}>
								Tools &gt; Import/Export Players
							</a>
							.
						</p>
					</div>
				</div>
				<div className="card border-radius-bottom-sm-0">
					<div className="card-body">
						<h3 className="card-title">Customize Teams</h3>
						<p className="card-text">
							Create, disable, and edit teams in your league at{" "}
							<a href={helpers.leagueUrl(["manage_teams"])}>
								Tools &gt; Manage Teams
							</a>
							. Do the same for divisions and conferences at{" "}
							<a href={helpers.leagueUrl(["manage_confs"])}>
								Tools &gt; Manage Confs
							</a>
							.
						</p>
					</div>
				</div>
			</div>

			<div className="card-group">
				<div className="card border-top-sm-0 border-radius-top-sm-0">
					<div className="card-body">
						<h3 className="card-title">Control Other Teams</h3>
						<p className="card-text">
							You can become the GM of another team at any time by going to{" "}
							<a href={helpers.leagueUrl(["new_team"])}>
								Tools &gt; Switch Team
							</a>
							, or you can control multiple teams simultaneously at{" "}
							<a href={helpers.leagueUrl(["multi_team_mode"])}>
								Tools &gt; Multi Team Mode
							</a>
							.
						</p>
					</div>
				</div>
				<div className="card border-top-sm-0 border-radius-top-sm-0">
					<div className="card-body">
						<h3 className="card-title">Force Results</h3>
						<p className="card-text">
							Force any trade to go through by clicking the "Force Trade"
							checkbox on the <a href={helpers.leagueUrl(["trade"])}>Trade</a>{" "}
							page. Or really play God and pick which team will win a game
							before it happens, from either{" "}
							<a href={helpers.leagueUrl(["schedule"])}>Team &gt; Schedule</a>{" "}
							or the{" "}
							<a href={helpers.leagueUrl(["daily_schedule"])}>
								{DAILY_SCHEDULE}
							</a>{" "}
							page.
						</p>
					</div>
				</div>
				<div className="card border-top-sm-0 border-radius-top-sm-0">
					<div className="card-body">
						<h3 className="card-title">Edit Awards, Draft, Playoffs...</h3>
						<p className="card-text">
							Decide who should win any end-of-season awards (or create your own
							awards) at{" "}
							<a href={helpers.leagueUrl(["edit_award_winners"])}>
								Tools &gt; Edit Award Winners
							</a>
							. Rig the{" "}
							<a href={helpers.leagueUrl(["draft_lottery"])}>draft lottery</a>.
							Pick new{" "}
							<a href={helpers.leagueUrl(["playoffs"])}>playoff teams</a>. And
							so much more!
						</p>
					</div>
				</div>
			</div>

			{isSport("basketball") ? <LayaGmLogCard /> : null}
		</div>
	);
};

export default GodMode;
