import { Fragment, useState } from "react";
import { ButtonGroup, Dropdown, DropdownButton } from "react-bootstrap";
import clsx from "clsx";
import { PLAYER } from "../../../common/constants.ts";
import { isSport } from "../../../common/sportFunctions.ts";
import type { GameAttributesLeague, View } from "../../../common/types.ts";
import { helpers } from "../../util/helpers.ts";
import { toWorker } from "../../util/toWorker.ts";
import { confirm } from "../../util/confirm.tsx";
import { realtimeUpdate } from "../../util/realtimeUpdate.ts";
import { useLocal } from "../../util/local.ts";
import { CountryFlag } from "../../components/CountryFlag.tsx";
import { Height } from "../../components/Height.tsx";
import { Weight } from "../../components/Weight.tsx";
import { InjuryIcon } from "../../components/InjuryIcon.tsx";
import { JerseyNumber } from "../../components/JerseyNumber.tsx";
import { PlayerPicture } from "../../components/PlayerPicture.tsx";
import { WatchBlock } from "../../components/WatchBlock.tsx";
import DropdownLinks from "../../components/DropdownLinks.tsx";
import {
	NegotiationModal,
	useNegotiationModal,
} from "../../components/NegotiationModal.tsx";
import Note from "./Note.tsx";
import { AwardsSummary } from "./AwardsSummary.tsx";
import { RatingsOverview } from "./RatingsOverview.tsx";

const RATING_GROUPS_BASKETBALL: {
	title: string;
	items: [label: string, key: string][];
}[] = [
	{
		title: "Physical",
		items: [
			["Height", "hgt"],
			["Strength", "stre"],
			["Speed", "spd"],
			["Jumping", "jmp"],
			["Endurance", "endu"],
		],
	},
	{
		title: "Shooting",
		items: [
			["Inside", "ins"],
			["Dunks / Layups", "dnk"],
			["Free Throws", "ft"],
			["Mid Range", "fg"],
			["Three Pointers", "tp"],
		],
	},
	{
		title: "Skill",
		items: [
			["Offensive IQ", "oiq"],
			["Defensive IQ", "diq"],
			["Dribbling", "drb"],
			["Passing", "pss"],
			["Rebounding", "reb"],
		],
	},
];

const formatStat = (value: unknown, stat?: string) => {
	if (typeof value !== "number" || Number.isNaN(value)) {
		return "—";
	}
	return stat ? helpers.roundStat(value, stat) : String(value);
};

const quality = (value: number) => {
	if (value >= 85) {
		return "elite";
	}
	if (value >= 75) {
		return "very good";
	}
	if (value >= 65) {
		return "solid";
	}
	if (value >= 55) {
		return "average";
	}
	if (value >= 45) {
		return "below average";
	}
	return "weak";
};

const Relatives = ({
	gender,
	pid,
	relatives,
}: {
	gender: GameAttributesLeague["gender"];
	pid: number;
	relatives: View<"player">["player"]["relatives"];
}) => {
	const [showAll, setShowAll] = useState(false);

	if (relatives.length === 0) {
		return null;
	}

	const numToShow = showAll || relatives.length <= 3 ? relatives.length : 2;
	const numToHide = relatives.length - numToShow;

	return (
		<>
			{relatives.slice(0, numToShow).map((rel) => {
				return (
					<Fragment key={rel.pid}>
						{helpers.getRelativeType(gender, rel.type)}:{" "}
						<a href={helpers.leagueUrl(["player", rel.pid])}>{rel.name}</a>
						<br />
					</Fragment>
				);
			})}
			{numToHide > 0 ? (
				<>
					<button
						className="btn btn-link p-0 m-0 border-0"
						onClick={() => {
							setShowAll(true);
						}}
					>
						...show {numToHide} more relatives
					</button>
					<br />
				</>
			) : null}
			<a href={helpers.leagueUrl(["frivolities", "relatives", pid])}>
				(Family details)
			</a>
		</>
	);
};

const ComparePlayerButton = ({
	pid,
	randomDebutsForeverPids,
	season,
}: {
	pid: number;
	randomDebutsForeverPids: number[] | undefined;
	season: number | "career";
}) => {
	const normalCompareUrl = helpers.leagueUrl([
		"compare_players",
		`${pid}-${season}-r`,
	]);

	if (randomDebutsForeverPids) {
		return (
			<DropdownButton
				as={ButtonGroup}
				variant="light-bordered"
				title="Compare player"
			>
				<Dropdown.Item href={normalCompareUrl}>Alone</Dropdown.Item>
				<Dropdown.Item
					href={helpers.leagueUrl([
						"compare_players",
						randomDebutsForeverPids.map((pid) => `${pid}-career-r`).join(","),
					])}
				>
					With random debuts forever versions
				</Dropdown.Item>
			</DropdownButton>
		);
	}

	return (
		<a className="btn btn-light-bordered" href={normalCompareUrl}>
			Compare player
		</a>
	);
};

const Cockpit = (props: View<"player">) => {
	const {
		bestPos,
		customMenu,
		jerseyNumberInfos,
		player,
		randomDebutsForeverPids,
		recentGames,
		retired,
		teamColors,
		teamJersey,
		teamName,
		teamURL,
		willingToSign,
	} = props;

	const {
		challengeNoRatings,
		gender,
		godMode,
		lid,
		salaryCap,
		season: currentSeason,
		spectator,
		userTid,
	} = useLocal([
		"challengeNoRatings",
		"gender",
		"godMode",
		"lid",
		"salaryCap",
		"season",
		"spectator",
		"userTid",
	]);

	const showRatings = !challengeNoRatings || retired;

	const freeAgent = player.tid === PLAYER.FREE_AGENT;
	const injured = player.injury.gamesRemaining > 0;
	const showContract =
		player.tid !== PLAYER.UNDRAFTED &&
		player.tid !== PLAYER.UNDRAFTED_FANTASY_TEMP &&
		player.tid !== PLAYER.RETIRED;
	const showTradeFor = player.tid !== userTid && player.tid >= 0;
	const showTradingBlock = player.tid === userTid;

	const latestRating = player.ratings.at(-1);
	const currentRating = latestRating;

	const regularStatsRows = player.stats.filter((row) => !row.playoffs);
	const statsRow =
		regularStatsRows.findLast((row) => row.season === currentSeason) ??
		regularStatsRows.at(-1);
	const row = statsRow as Record<string, number> | undefined;

	const gameLogSeason =
		player.stats.at(-1)?.season ??
		player.ratings.at(-1)?.season ??
		currentSeason;

	const chartGames = recentGames.slice(0, 7).reverse();
	const maxPts = Math.max(1, ...chartGames.map((g) => g.pts));

	const scoutingEntries = RATING_GROUPS_BASKETBALL.flatMap((group) =>
		group.items.map(([label, key]) => ({
			label,
			key,
			value: (currentRating as any)?.[key] as number | undefined,
		})),
	)
		.filter(
			(entry): entry is { label: string; key: string; value: number } =>
				typeof entry.value === "number",
		)
		.sort((a, b) => b.value - a.value);
	const strengths = scoutingEntries.slice(0, 3);
	const concerns = [...scoutingEntries].reverse().slice(0, 3);

	const salaryRows = player.salaries
		.filter((s) => s.season >= currentSeason)
		.slice(0, 2);
	const contractAmount = player.contract.amount;
	const contractExp = player.contract.exp;
	const capHit =
		salaryCap > 0 && contractAmount
			? ((contractAmount * 1000) / salaryCap) * 100
			: undefined;

	const negotiationModal = useNegotiationModal();

	const statusChip = injured ? (
		<span className="sc-chip sc-chip--red">
			Injured · {player.injury.gamesRemaining}g
		</span>
	) : retired ? (
		<span className="sc-chip sc-chip--muted">Retired</span>
	) : freeAgent ? (
		<span className="sc-chip">Free agent</span>
	) : player.tid === PLAYER.UNDRAFTED ||
	  player.tid === PLAYER.UNDRAFTED_FANTASY_TEMP ? (
		<span className="sc-chip">Prospect</span>
	) : (
		<span className="sc-chip sc-chip--green">Healthy</span>
	);

	const teamStatusText = retired
		? "Retired"
		: freeAgent
			? "Free agent"
			: player.tid === PLAYER.UNDRAFTED ||
				  player.tid === PLAYER.UNDRAFTED_FANTASY_TEMP
				? "Draft prospect"
				: "Active roster";

	const draftDetails =
		player.draft.round > 0 ? (
			<>
				<a href={helpers.leagueUrl(["draft_history", player.draft.year])}>
					{player.draft.year}
				</a>{" "}
				· R{player.draft.round} #{player.draft.pick} (
				<a
					href={helpers.leagueUrl([
						"draft_team_history",
						`${player.draftAbbrev}_${player.draft.tid}`,
					])}
				>
					{player.draftAbbrev}
				</a>
				)
			</>
		) : (
			<>
				<a href={helpers.leagueUrl(["draft_history", player.draft.year])}>
					{player.draft.year}
				</a>
			</>
		);
	const draftNode =
		player.draft.round > 0 ? (
			<>Draft {draftDetails}</>
		) : (
			<>Undrafted {draftDetails}</>
		);

	const college =
		player.college && player.college !== "" ? player.college : "None";
	const showCollege = !(isSport("hockey") && college === "None");

	return (
		<div className="sc-ds pk-cockpit">
			<div className="pk-toolbar">
				<a href={teamURL ?? helpers.leagueUrl(["roster"])}>
					‹ {retired ? "Players" : "Roster"}
				</a>
				<span className="sep">/</span>
				{teamURL ? <a href={teamURL}>{teamName}</a> : <span>{teamName}</span>}
				<span className="sep">/</span>
				<span className="pk-crumb-current">
					{player.jerseyNumber ? `#${player.jerseyNumber} ` : ""}
					{player.name}
				</span>
				<div className="pk-toolbar-right">
					<a
						className="is-active"
						href={helpers.leagueUrl(["player", player.pid])}
					>
						Overview
					</a>
					{player.tid !== PLAYER.UNDRAFTED ? (
						<a
							href={helpers.leagueUrl([
								"player_game_log",
								player.pid,
								gameLogSeason,
							])}
						>
							Game log →
						</a>
					) : null}
					{customMenu ? (
						<DropdownLinks
							hideTitle
							inLeague
							lid={lid}
							menuItems={[customMenu]}
						/>
					) : null}
					<a
						href="#"
						title="Open in new window"
						onClick={(event) => {
							event.preventDefault();
							window.open(
								`${document.URL}?w=popup`,
								String(Date.now()),
								"height=600,width=800,scrollbars=yes",
							);
						}}
					>
						↗
					</a>
				</div>
			</div>

			<header className="pk-head">
				<div className="pk-face">
					<PlayerPicture
						face={player.face}
						imgURL={player.imgURL}
						colors={teamColors}
						jersey={teamJersey}
					/>
				</div>
				<div className="pk-id">
					<div className="pk-kicker">
						{bestPos} · {teamStatusText}
					</div>
					<h1 className="pk-name">{player.name}</h1>
					<div className="pk-meta">
						{teamURL ? (
							<a href={teamURL}>{teamName}</a>
						) : (
							<span>{teamName}</span>
						)}
						<span className="sep">·</span>
						<span>
							<Height inches={player.hgt} /> · <Weight pounds={player.weight} />
						</span>
						<span className="sep">·</span>
						{player.ageAtDeath === null ? (
							<span>{player.age} yrs</span>
						) : (
							<span>
								Died {player.diedYear} ({player.ageAtDeath})
							</span>
						)}
						<span className="sep">·</span>
						<span>{draftNode}</span>
						{player.srID && !player.srID.startsWith("dp_") ? (
							<>
								<span className="sep">·</span>
								<a
									href={`https://www.basketball-reference.com/players/${player.srID[0]}/${player.srID}.html`}
								>
									BBRef
								</a>
							</>
						) : null}
					</div>
					<div className="pk-tags">
						{statusChip}
						{showContract && contractExp ? (
							<span
								className={clsx(
									"sc-chip",
									contractExp === currentSeason ? undefined : "sc-chip--muted",
								)}
							>
								{contractExp === currentSeason
									? "Expiring"
									: `Contract thru ${contractExp}`}
							</span>
						) : null}
						{player.jerseyNumber ? (
							<a
								className="sc-chip sc-chip--muted"
								href={helpers.leagueUrl([
									"frivolities",
									"most",
									"jersey_number",
									player.jerseyNumber,
								])}
							>
								#{player.jerseyNumber}
							</a>
						) : null}
						<WatchBlock pid={player.pid} defaultWatch={player.watch} />
					</div>
				</div>
				{showRatings && currentRating ? (
					<div className="pk-ovr">
						<div className="pk-ovr-cell">
							<div className="k">OVR</div>
							<div className="v is-amber">{currentRating.ovr}</div>
						</div>
						<div className="pk-ovr-rule" />
						<div className="pk-ovr-cell">
							<div className="k">POT</div>
							<div className="v is-pot">{currentRating.pot}</div>
						</div>
					</div>
				) : null}
				<div className="pk-actions">
					{!spectator && (showTradeFor || showTradingBlock) ? (
						<button
							className="btn btn-primary"
							disabled={player.untradable}
							onClick={() => {
								if (showTradeFor) {
									toWorker("actions", "tradeFor", { pid: player.pid });
								} else {
									toWorker("actions", "addToTradingBlock", {
										pids: [player.pid],
									});
								}
							}}
							title={player.untradableMsg}
						>
							{showTradeFor ? "Trade for" : "Trading block"}
						</button>
					) : null}
					{!spectator && freeAgent ? (
						<button
							className="btn btn-primary"
							disabled={!willingToSign}
							onClick={async () => {
								await negotiationModal.negotiate(player.pid);
							}}
							title={
								willingToSign
									? undefined
									: `${player.name} refuses to negotiate with you`
							}
						>
							Negotiate contract
						</button>
					) : null}
					<ComparePlayerButton
						pid={player.pid}
						randomDebutsForeverPids={randomDebutsForeverPids}
						season={retired ? "career" : player.ratings.at(-1)!.season}
					/>
					<a
						href={helpers.leagueUrl(["customize_player", player.pid])}
						className={clsx(
							"btn",
							godMode ? "btn-outline-god-mode" : "btn-light-bordered",
						)}
					>
						Edit
					</a>
				</div>
			</header>

			{godMode ? (
				<div className="pk-god">
					<button
						className="btn btn-outline-god-mode btn-sm"
						onClick={async () => {
							const proceed = await confirm(
								`Are you sure you want to delete ${player.name}?`,
								{
									okText: "Delete player",
								},
							);
							if (proceed) {
								await toWorker("main", "removePlayers", [player.pid]);

								realtimeUpdate([], helpers.leagueUrl([]));
							}
						}}
					>
						Delete
					</button>
					<a
						href={helpers.leagueUrl(["customize_player", player.pid, "clone"])}
						className="btn btn-outline-god-mode btn-sm"
					>
						Clone
					</a>
					{injured ? (
						<button
							className="btn btn-outline-god-mode btn-sm"
							onClick={async () => {
								await toWorker("main", "clearInjuries", [player.pid]);
							}}
						>
							Heal injury
						</button>
					) : null}
				</div>
			) : null}

			<div className="pk-grid">
				<div className="pk-col">
					{/* Attributes */}
					<section className="sc-panel">
						<div className="sc-panel-in">
							<div className="sc-panel-head">
								<h2 className="sc-panel-title" style={{ fontSize: 19 }}>
									Attributes
								</h2>
								<span className="sc-panel-sub">
									Current ratings · {currentSeason}
								</span>
							</div>
							{showRatings && isSport("basketball") ? (
								<div className="pk-attrs">
									{RATING_GROUPS_BASKETBALL.map((group) => (
										<div className="pk-attr-col" key={group.title}>
											<h3>{group.title}</h3>
											{group.items.map(([label, key]) => {
												const value = (currentRating as any)?.[key];
												const num = typeof value === "number" ? value : 0;
												return (
													<div
														key={key}
														className={clsx("pk-attr", num >= 66 && "is-hi")}
													>
														<span className="k">{label}</span>
														<span className="sc-segs">
															{Array.from({ length: 10 }, (_, i) => (
																<i
																	key={i}
																	className={
																		i < Math.round(num / 10) ? "on" : undefined
																	}
																/>
															))}
														</span>
														<span className="v">
															{typeof value === "number" ? value : "—"}
														</span>
													</div>
												);
											})}
										</div>
									))}
								</div>
							) : showRatings ? (
								<div className="pk-legacy-ratings">
									<RatingsOverview ratings={player.ratings} />
								</div>
							) : (
								<div className="pk-empty">
									Ratings are hidden in challenge mode.
								</div>
							)}
						</div>
					</section>

					{/* Production */}
					<section className="sc-panel">
						<div className="sc-panel-in">
							<div className="sc-panel-head">
								<h2 className="sc-panel-title" style={{ fontSize: 19 }}>
									Production
								</h2>
								<span className="sc-panel-sub">
									{statsRow
										? `${statsRow.season} regular season · ${statsRow.gp} games`
										: "No stats yet"}
								</span>
								<div className="pk-panel-right">
									{player.tid !== PLAYER.UNDRAFTED ? (
										<a
											className="sc-link"
											href={helpers.leagueUrl([
												"player_game_log",
												player.pid,
												gameLogSeason,
											])}
										>
											Full stats →
										</a>
									) : null}
								</div>
							</div>
							{statsRow && row ? (
								<>
									<div className="pk-kpi-strip">
										<div className="pk-kpi is-amber">
											<div className="k">Points</div>
											<div className="v">{formatStat(row.pts, "pts")}</div>
											<div className="sub">per game</div>
										</div>
										<div className="pk-kpi">
											<div className="k">Rebounds</div>
											<div className="v">{formatStat(row.trb, "trb")}</div>
											<div className="sub">per game</div>
										</div>
										<div className="pk-kpi">
											<div className="k">Assists</div>
											<div className="v">{formatStat(row.ast, "ast")}</div>
											<div className="sub">per game</div>
										</div>
										<div className="pk-kpi">
											<div className="k">PER</div>
											<div className="v">{formatStat(row.per, "per")}</div>
											<div className="sub">efficiency</div>
										</div>
									</div>
									<div className="pk-prod-row">
										<div className="pk-stat-grid">
											{(
												[
													["Min", "min"],
													["FG%", "fgp"],
													["3P%", "tpp"],
													["FT%", "ftp"],
													["TS%", "tsp"],
													["USG%", "usgp"],
													["Win shares", "ws"],
													["TOV", "tov"],
												] as [string, string][]
											).map(([label, stat]) => (
												<div className="pk-stat" key={stat}>
													<div className="k">{label}</div>
													<div className="v">{formatStat(row[stat], stat)}</div>
												</div>
											))}
										</div>
										{chartGames.length > 0 ? (
											<div className="pk-chart">
												<div className="pk-chart-top">
													<span className="k">Points by game</span>
													<span className="v">last {chartGames.length}</span>
												</div>
												<div className="pk-bars" aria-hidden="true">
													{chartGames.map((g) => (
														<div className="pk-bar" key={g.gid}>
															<b>{Math.round(g.pts)}</b>
															<i
																style={{
																	height: Math.max(
																		6,
																		Math.round((g.pts / maxPts) * 28),
																	),
																}}
															/>
															<span>
																{g.home ? "vs" : "@"}{" "}
																{g.oppAbbrev.toLowerCase()}
															</span>
														</div>
													))}
												</div>
											</div>
										) : null}
									</div>
								</>
							) : (
								<div className="pk-empty">
									No stats recorded yet for {player.name}.
								</div>
							)}
						</div>
					</section>

					{/* Recent games */}
					{isSport("basketball") && !retired ? (
						<section className="sc-panel">
							<div className="sc-panel-in">
								<div className="sc-panel-head">
									<h2 className="sc-panel-title" style={{ fontSize: 17 }}>
										Recent games
									</h2>
									<span className="sc-panel-sub">
										Last {Math.min(recentGames.length, 5)} · regular season
									</span>
									<div className="pk-panel-right">
										<a
											className="sc-link"
											href={helpers.leagueUrl([
												"player_game_log",
												player.pid,
												gameLogSeason,
											])}
										>
											Game log →
										</a>
									</div>
								</div>
								{recentGames.length > 0 ? (
									<table className="pk-games">
										<thead>
											<tr>
												<th>Game</th>
												<th className="num">Min</th>
												<th className="num">Pts</th>
												<th className="num">Reb</th>
												<th className="num">Ast</th>
												<th className="num">FG</th>
												<th className="num">3P</th>
												<th className="num">+/−</th>
											</tr>
										</thead>
										<tbody>
											{recentGames.slice(0, 5).map((g) => (
												<tr key={g.gid}>
													<td>
														<span
															className={clsx(
																"pk-res",
																g.result === "W"
																	? "is-w"
																	: g.result === "L"
																		? "is-l"
																		: "is-t",
															)}
														>
															{g.result}
														</span>
														<span className="pk-opp">
															{g.home ? "vs" : "@"} {g.oppAbbrev}
															<span>
																{g.teamPts}–{g.oppPts}
															</span>
														</span>
													</td>
													<td className="num">{Math.round(g.min)}</td>
													<td className="num">{g.pts}</td>
													<td className="num">{g.trb}</td>
													<td className="num">{g.ast}</td>
													<td className="num">
														{g.fg}–{g.fga}
													</td>
													<td className="num">
														{g.tp}–{g.tpa}
													</td>
													<td
														className="num"
														style={{
															color:
																g.diff > 0
																	? "var(--sc-green)"
																	: g.diff < 0
																		? "var(--sc-red)"
																		: undefined,
														}}
													>
														{g.diff > 0 ? `+${g.diff}` : g.diff}
													</td>
												</tr>
											))}
										</tbody>
									</table>
								) : (
									<div className="pk-empty">
										No games played yet this season.
									</div>
								)}
							</div>
						</section>
					) : null}
				</div>

				{/* Rail droit */}
				<aside className="pk-rail">
					{/* Contrat */}
					{retired ? (
						<section className="sc-panel">
							<div className="sc-panel-in">
								<div className="sc-panel-head">
									<h2 className="sc-panel-title" style={{ fontSize: 17 }}>
										Career earnings
									</h2>
									<div className="pk-panel-right">
										<span className="sc-chip sc-chip--muted">Retired</span>
									</div>
								</div>
								<div className="pk-contract-big">
									<span className="v">
										{helpers.formatCurrency(player.salariesTotal, "M")}
									</span>
								</div>
							</div>
						</section>
					) : showContract || freeAgent ? (
						<section className="sc-panel">
							<div className="sc-panel-in">
								<div className="sc-panel-head">
									<h2 className="sc-panel-title" style={{ fontSize: 17 }}>
										Contract
									</h2>
									<span className="sc-panel-sub">
										{freeAgent
											? "Free agent"
											: contractExp === currentSeason
												? "Final year"
												: "Active"}
									</span>
									<div className="pk-panel-right">
										{contractExp && !freeAgent ? (
											<span
												className={clsx(
													"sc-chip",
													contractExp === currentSeason
														? undefined
														: "sc-chip--muted",
												)}
											>
												{contractExp === currentSeason
													? "Expiring"
													: `Thru ${contractExp}`}
											</span>
										) : null}
									</div>
								</div>
								<div className="pk-contract-big">
									<span className="v">
										{helpers.formatCurrency(contractAmount, "M")}
									</span>
									<span className="u">/ year</span>
								</div>
								{!freeAgent && salaryRows.length > 0 ? (
									<div className="pk-years">
										{salaryRows.map((s) => (
											<div className="pk-year" key={s.season}>
												<div className="y">
													{s.season}-
													{String((s.season + 1) % 100).padStart(2, "0")}
												</div>
												<div className="a">
													{helpers.formatCurrency(s.amount, "M")}
												</div>
											</div>
										))}
									</div>
								) : null}
								<div className="pk-dl">
									{freeAgent ? (
										<div className="pk-row">
											<span>Status</span>
											<b className="is-amber">Asking for a contract</b>
										</div>
									) : (
										<>
											{player.salariesTotal > 0 ? (
												<div className="pk-row">
													<span>Remaining value</span>
													<b className="is-amber">
														{helpers.formatCurrency(player.salariesTotal, "M")}
													</b>
												</div>
											) : null}
											{capHit !== undefined ? (
												<div className="pk-row">
													<span>Cap hit</span>
													<b>{capHit.toFixed(1)}%</b>
												</div>
											) : null}
											{contractExp ? (
												<div className="pk-row">
													<span>Expires</span>
													<b>after {contractExp}</b>
												</div>
											) : null}
										</>
									)}
								</div>
							</div>
						</section>
					) : null}

					{/* Scouting summary */}
					{showRatings &&
					isSport("basketball") &&
					strengths.length > 0 &&
					concerns.length > 0 ? (
						<section className="sc-panel">
							<div className="sc-panel-in">
								<div className="sc-panel-head">
									<h2 className="sc-panel-title" style={{ fontSize: 17 }}>
										Scouting summary
									</h2>
									<span className="sc-panel-sub">From current ratings</span>
								</div>
								<div className="pk-body">
									<ul className="pk-bullets">
										{strengths.map((entry) => (
											<li key={entry.key}>
												<span className="mark is-plus">+</span>
												<span>
													<b>{entry.label}</b> — {entry.value},{" "}
													{quality(entry.value)}
												</span>
											</li>
										))}
										{concerns.map((entry) => (
											<li key={entry.key}>
												<span className="mark is-minus">−</span>
												<span>
													<b>{entry.label}</b> — {entry.value},{" "}
													{quality(entry.value)}
												</span>
											</li>
										))}
									</ul>
								</div>
							</div>
						</section>
					) : null}

					{/* Notes */}
					<section className="sc-panel">
						<div className="sc-panel-in">
							<div className="sc-panel-head">
								<h2 className="sc-panel-title" style={{ fontSize: 17 }}>
									GM notes
								</h2>
								<div className="pk-panel-right">
									<a
										className="sc-link"
										href={helpers.leagueUrl(["notes", "player"])}
									>
										All notes →
									</a>
								</div>
							</div>
							<div className="pk-note-box">
								<Note
									key={player.pid}
									note={player.note}
									info={{
										type: "player",
										pid: player.pid,
									}}
								/>
							</div>
						</div>
					</section>

					{injured ? (
						<section className="sc-panel">
							<div className="sc-panel-in p-pad">
								<div className="pk-between pk-injury-row">
									<span>
										<InjuryIcon injury={player.injury} />{" "}
										<span className="pk-meta">
											{player.injury.type} · {player.injury.gamesRemaining}{" "}
											games remaining
										</span>
									</span>
								</div>
							</div>
						</section>
					) : null}
				</aside>
			</div>

			<section className="sc-panel pk-file-panel">
				<div className="sc-panel-in">
					<div className="sc-panel-head">
						<h2 className="sc-panel-title" style={{ fontSize: 17 }}>
							Player file
						</h2>
						<span className="sc-panel-sub">Bio · family · jerseys</span>
					</div>
					<div className="pk-file-grid">
						<div className="pk-file-bio">
							<div className="pk-dl">
								<div className="pk-row">
									<span>Height / weight</span>
									<b>
										<Height inches={player.hgt} /> ·{" "}
										<Weight pounds={player.weight} />
									</b>
								</div>
								<div className="pk-row">
									<span>Born</span>
									<b>
										{player.born.year} ·{" "}
										<a
											href={helpers.leagueUrl([
												"frivolities",
												"most",
												"country",
												window.encodeURIComponent(
													helpers.getCountry(player.born.loc),
												),
											])}
										>
											{player.born.loc}
											<CountryFlag className="ms-1" country={player.born.loc} />
										</a>
									</b>
								</div>
								{player.ageAtDeath === null ? (
									<div className="pk-row">
										<span>Age</span>
										<b>{player.age}</b>
									</div>
								) : (
									<div className="pk-row">
										<span>Died</span>
										<b>
											{player.diedYear} ({player.ageAtDeath})
										</b>
									</div>
								)}
								<div className="pk-row">
									<span>{player.draft.round > 0 ? "Draft" : "Undrafted"}</span>
									<b>{draftDetails}</b>
								</div>
								{showCollege ? (
									<div className="pk-row">
										<span>College</span>
										<b>
											<a
												href={helpers.leagueUrl([
													"frivolities",
													"most",
													"college",
													window.encodeURIComponent(college),
												])}
											>
												{college}
											</a>
										</b>
									</div>
								) : null}
								<div className="pk-row">
									<span>Experience</span>
									<b>
										{player.experience === 0
											? "None"
											: `${player.experience} year${
													player.experience > 1 ? "s" : ""
												}`}
									</b>
								</div>
							</div>
						</div>
						<div className="pk-file-col">
							<div className="pk-file-block">
								<div className="label">Family</div>
								{player.relatives.length > 0 ? (
									<Relatives
										gender={gender}
										pid={player.pid}
										relatives={player.relatives}
									/>
								) : (
									<span className="pk-file-none">None on file</span>
								)}
							</div>
							<div className="pk-file-block">
								<div className="label">Honors</div>
								{player.awards.length > 0 ? (
									<AwardsSummary awards={player.awards} />
								) : (
									<span className="pk-file-none">No awards yet</span>
								)}
							</div>
						</div>
						<div className="pk-file-col">
							<div className="pk-file-block">
								<div className="label">Jerseys</div>
								{jerseyNumberInfos.length > 0 ? (
									<div className="pk-jerseys">
										{jerseyNumberInfos.map((info, i) => {
											let onClick;
											let extraText;
											const t = info.t;
											if (t && (t.tid === userTid || godMode)) {
												const isCurrentTeamAndNumber =
													info.end >= currentSeason && t.tid === player.tid;

												// Don't allow retiring current number, cause it behaves weirdly
												if (!isCurrentTeamAndNumber) {
													onClick = async () => {
														if (info.retiredIndex >= 0) {
															await toWorker(
																"main",
																"retiredJerseyNumberDelete",
																{
																	tid: t.tid,
																	i: info.retiredIndex,
																},
															);
														} else {
															await toWorker(
																"main",
																"retiredJerseyNumberUpsert",
																{
																	tid: t.tid,
																	info: {
																		number: info.number,
																		seasonRetired: currentSeason,
																		seasonTeamInfo: info.end,
																		pid: player.pid,
																		text: "",
																	},
																},
															);
														}
													};
													extraText = `click to ${
														info.retiredIndex >= 0 ? "unretire" : "retire"
													} jersey`;
												}
											}
											return (
												<JerseyNumber
													key={i}
													onClick={onClick}
													extraText={extraText}
													retired={info.retiredIndex >= 0}
													{...info}
												/>
											);
										})}
									</div>
								) : (
									<span className="pk-file-none">None on file</span>
								)}
							</div>
						</div>
					</div>
				</div>
			</section>

			<NegotiationModal {...negotiationModal.props} />
		</div>
	);
};

export default Cockpit;
