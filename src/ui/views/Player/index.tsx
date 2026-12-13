import { DataTable } from "../../components/DataTable/index.tsx";
import { dropdownOptions } from "../../hooks/useDropdownOptions.tsx";
import Injuries from "./Injuries.tsx";
import useTitleBar from "../../hooks/useTitleBar.tsx";
import { helpers } from "../../util/helpers.ts";
import { getCols } from "../../../common/getCols.ts";
import type { View } from "../../../common/types.ts";
import {
	SeasonIcons,
	seasonWithIconsCol,
} from "../../components/SeasonIcons.tsx";
import TopStuff from "./TopStuff.tsx";
import { wrappedSalaryPayers } from "./SalaryPayers.tsx";
import { PLAYER } from "../../../common/constants.ts";
import HideableSection from "../../components/HideableSection.tsx";
import { StatsTable } from "./StatsTable.tsx";
import {
	highlightLeaderText,
	SeasonLink,
	wrappedMaybeBold,
} from "./common.tsx";
import { wrappedTeamAbbrevLink } from "../../components/TeamAbbrevLink.tsx";
import { wrappedCurrency } from "../../components/wrappedCurrency.ts";
import { groupAwards } from "../../util/groupAwards.ts";
import { InjuryIcon } from "../../components/InjuryIcon.tsx";
import { wrappedSkillsBlock } from "../../components/SkillsBlock.tsx";
import { SafeHtml } from "../../components/SafeHtml.tsx";
import { useLocal } from "../../util/local.ts";
import { wrappedSeasonAwards } from "./SeasonAwards.tsx";
import { last, orderBy } from "../../../common/utils.ts";

const Player2 = ({
	bestPos,
	canChangeProgs,
	customMenu,
	draftStatus,
	events,
	feats,
	jerseyNumberInfos,
	leaders,
	player,
	randomDebutsForeverPids,
	ratings,
	retired,
	statTables,
	statSummary,
	teamColors,
	teamJersey,
	teamName,
	teamURL,
	willingToSign,
}: View<"player">) => {
	const { challengeNoRatings, season: currentSeason } = useLocal([
		"challengeNoRatings",
		"season",
	]);
	const showRatings = !challengeNoRatings || retired;

	useTitleBar({
		title: player.name,
		customMenu,
		dropdown:
			player.tid !== PLAYER.UNDRAFTED
				? {
						fields: [
							{
								key: "profile",
								label: "Player page",
								options: dropdownOptions.playerProfile,
								value: "overview",
							},
						],
						urlOverride: ({ profile }) => {
							if (profile !== "gameLog") {
								return ["player", player.pid];
							}

							let gameLogSeason;
							if (player.stats.length > 0) {
								gameLogSeason = player.stats.at(-1)!.season;
							} else if (player.ratings.length > 0) {
								gameLogSeason = last(player.ratings).season;
							} else {
								gameLogSeason = currentSeason;
							}

							return ["player_game_log", player.pid, gameLogSeason];
						},
					}
				: undefined,
	});

	const awardsGrouped = groupAwards(player.awards);

	let hasLeader = false;
	for (const row of Object.values(leaders)) {
		if (row && (row.attrs.has("age") || row.ratings.size > 0)) {
			hasLeader = true;
			break;
		}
	}

	const awardsBySeason = Map.groupBy(
		orderBy(
			player.awards.filter(
				(award) => award.type === undefined || award.type === "All-Star",
			),
			(award) => (award.type === undefined ? 0 : 1),
		),
		(award) => award.season,
	);

	return (
		<>
			<TopStuff
				bestPos={bestPos}
				canChangeProgs={canChangeProgs}
				currentSeason={currentSeason}
				draftStatus={draftStatus}
				jerseyNumberInfos={jerseyNumberInfos}
				player={player}
				randomDebutsForeverPids={randomDebutsForeverPids}
				retired={retired}
				showRatings={showRatings}
				statSummary={statSummary}
				teamColors={teamColors}
				teamJersey={teamJersey}
				teamName={teamName}
				teamURL={teamURL}
				willingToSign={willingToSign}
			/>

			{statTables.map(({ key, name, onlyShowIf, stats, superCols }) => (
				<StatsTable
					awardsBySeason={awardsBySeason}
					careerStatsScaled={player.careerStatsScaled[key]}
					key={key}
					name={name}
					onlyShowIf={onlyShowIf}
					stats={stats}
					superCols={superCols}
					p={player}
					leaders={leaders}
				/>
			))}

			<HideableSection
				title="Ratings"
				description={hasLeader && showRatings ? highlightLeaderText : null}
			>
				<DataTable
					className="mb-3 datatable-negative-margin-top"
					cols={getCols(
						[
							"Year",
							"Team",
							"Age",
							"Pos",
							"Ovr",
							"Pot",
							...ratings.map((rating) => `rating:${rating}`),
							"Skills",
							"Awards",
						],
						{ Year: seasonWithIconsCol },
					)}
					defaultSort={[0, "asc"]}
					defaultStickyCols={2}
					controls="menu"
					name="Player:Ratings"
					rows={player.ratings.map((r, i) => {
						return {
							key: i,
							data: [
								{
									classNames: r.progsRerolled ? "god-mode" : undefined,
									searchValue: r.season,
									sortValue: i,
									title: r.progsRerolled
										? "Progs were rerolled or cleared in God Mode"
										: undefined,
									value: (
										<>
											<SeasonLink pid={player.pid} season={r.season} />{" "}
											<SeasonIcons season={r.season} awards={player.awards} />
											{r.injuryIndex !== undefined &&
											player.injuries[r.injuryIndex] ? (
												<InjuryIcon
													injury={{
														type: player.injuries[r.injuryIndex]!.type,
														gamesRemaining: -1,
													}}
												/>
											) : null}
										</>
									),
								},
								wrappedTeamAbbrevLink({
									abbrev: r.abbrev,
									season: r.season,
									tid: r.tid,
								}),
								wrappedMaybeBold(leaders[r.season]?.attrs.has("age"), r.age),
								r.pos,
								showRatings
									? wrappedMaybeBold(
											leaders[r.season]?.ratings.has("ovr"),
											r.ovr,
										)
									: null,
								showRatings
									? wrappedMaybeBold(
											leaders[r.season]?.ratings.has("pot"),
											r.pot,
										)
									: null,
								...ratings.map((rating) =>
									showRatings
										? wrappedMaybeBold(
												leaders[r.season]?.ratings.has(rating),
												r[rating],
											)
										: null,
								),
								wrappedSkillsBlock({
									className: "skills-alone",
									skills: r.skills,
								}),
								wrappedSeasonAwards({
									awards: awardsBySeason.get(r.season),
									season: r.season,
								}),
							],
						};
					})}
				/>
			</HideableSection>

			<div className="row">
				<div className="col-6 col-md-3">
					<HideableSection title="Awards">
						{awardsGrouped.length > 0 ? (
							<table className="table table-nonfluid table-striped table-borderless table-sm player-awards">
								<tbody>
									{awardsGrouped.map((a, i) => {
										return (
											<tr key={i}>
												<td>
													{a.count > 1 ? `${a.count}x ` : null}
													{a.type} ({Object.values(a.seasons).flat().join(", ")}
													)
												</td>
											</tr>
										);
									})}
								</tbody>
							</table>
						) : null}
						{awardsGrouped.length === 0 ? <p>None</p> : null}
					</HideableSection>
				</div>
				<div className="col-6 col-md-3">
					<HideableSection title="Salaries">
						<DataTable
							className="datatable-negative-margin-top mb-3"
							cols={getCols(["Year", "Team", "Amount"], {
								Year: seasonWithIconsCol,
							})}
							controls="menu"
							defaultSort={[0, "asc"]}
							footer={{
								data: [
									"Total",
									null,
									helpers.formatCurrency(player.salariesTotal, "M"),
								],
							}}
							name="Player:Salaries"
							rows={player.salaries.map((s, i) => {
								return {
									key: i,
									data: [
										{
											searchValue: s.season,
											sortValue: i,
											value: (
												<>
													<SeasonLink pid={player.pid} season={s.season} />{" "}
													<SeasonIcons
														season={s.season}
														awards={player.awards}
													/>
												</>
											),
										},
										wrappedSalaryPayers(s),
										wrappedCurrency(s.amount, "M"),
									],
									classNames:
										s.type === "current"
											? "fw-bold"
											: s.type === "future"
												? "fst-italic"
												: undefined,
								};
							})}
						/>
					</HideableSection>
				</div>
				<div className="col-md-6">
					<HideableSection title="Statistical Feats">
						<div
							className="small-scrollbar"
							style={{
								maxHeight: 500,
								overflowY: "auto",
							}}
						>
							{feats.map((e) => {
								return (
									<p key={e.eid}>
										<b>{e.season}</b>: <SafeHtml dirty={e.text} />
									</p>
								);
							})}
						</div>
						{feats.length === 0 ? <p>None</p> : null}
					</HideableSection>
				</div>
			</div>

			<div className="row" style={{ marginBottom: "-1rem" }}>
				<div className="col-md-6 col-lg-4">
					<HideableSection title="Injuries">
						<Injuries injuries={player.injuries} showRatings={showRatings} />
					</HideableSection>
				</div>
				<div className="col-md-6 col-lg-8">
					<HideableSection title="Transactions">
						{events.map((e) => {
							return (
								<p key={e.eid}>
									<b>{e.season}</b>: <SafeHtml dirty={e.text} />
								</p>
							);
						})}
						{events.length === 0 ? <p>None</p> : null}
					</HideableSection>
				</div>
			</div>
		</>
	);
};

export default Player2;
