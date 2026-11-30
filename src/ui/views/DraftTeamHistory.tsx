import { DataTable } from "../components/DataTable/index.tsx";
import { MoreLinks } from "../components/MoreLinks.tsx";
import useTitleBar from "../hooks/useTitleBar.tsx";
import { helpers } from "../util/helpers.ts";
import { getCols } from "../../common/getCols.ts";
import { useLocal } from "../util/local.ts";
import type { View } from "../../common/types.ts";
import { PLAYER } from "../../common/constants.ts";
import { wrappedPlayerNameLabels } from "../components/PlayerNameLabels.tsx";
import { wrappedTeamAbbrevLink } from "../components/TeamAbbrevLink.tsx";
import type { DataTableRow } from "../components/DataTable/index.tsx";
import { wrappedAgeAtDeath } from "../components/AgeAtDeath.tsx";
import { wrappedDraftAbbrev } from "../components/DraftAbbrev.tsx";
import { wrappedSkillsBlock } from "../components/SkillsBlock.tsx";
import { wrappedPlusMinus } from "../components/PlusMinus.tsx";

const DraftTeamHistory = ({
	players,
	stats,
	team,
}: View<"draftTeamHistory">) => {
	const { challengeNoRatings, draftType, teamInfoCache, userTid } = useLocal([
		"challengeNoRatings",
		"draftType",
		"teamInfoCache",
		"userTid",
	]);

	const noDraft = draftType === "freeAgents";

	useTitleBar({
		title: noDraft ? "Prospects Team History" : "Draft Team History",
		dropdown: {
			fields: [
				{
					key: "team",
					options: { type: "teams", yourTeams: true },
					value: team,
				},
			],
			view: "draftTeamHistory",
		},
	});

	const superCols = [
		{
			title: "",
			colspan: 7,
		},
		{
			title: noDraft ? "As Prospect" : "At Draft",
			colspan: 5,
		},
		{
			title: "Current",
			colspan: 5,
		},
		{
			title: "Peak",
			colspan: 4,
		},
		{
			title: "Career Stats",
			colspan: stats.length,
		},
	];

	const cols = getCols([
		"Season",
		"Pick",
		"Pre-Lottery",
		"Change",
		"Odds",
		"Name",
		"Pos",
		"Team",
		"Age",
		"Ovr",
		"Pot",
		"Skills",
		"Team",
		"Age",
		"Ovr",
		"Pot",
		"Skills",
		"Age",
		"Ovr",
		"Pot",
		"Skills",
		...stats.map((stat) => `stat:${stat}`),
	]);

	const rows: DataTableRow<"player">[] = players.map((p) => {
		const showRatings = !challengeNoRatings || p.currentTid === PLAYER.RETIRED;

		return {
			key: p.pid,
			metadata: {
				type: "player",
				pid: p.pid,
				season: "career",
				playoffs: "regularSeason",
			},
			data: [
				{
					value: (
						<a href={helpers.leagueUrl(["draft_history", p.draft.year])}>
							{p.draft.year}
						</a>
					),
					searchValue: p.draft.year,
					sortValue: p.draft.year,
				},
				`${p.draft.round}-${p.draft.pick}`,
				p.preLotteryRank,
				p.lotteryChange !== undefined
					? wrappedPlusMinus(p.lotteryChange, 0)
					: undefined,
				p.lotteryProb !== undefined
					? {
							value: (
								<a href={helpers.leagueUrl(["draft_lottery", p.draft.year])}>
									{(p.lotteryProb * 100).toFixed(1)}%
								</a>
							),
							searchValue: `${(p.lotteryProb * 100).toFixed(1)}%`,
							sortValue: p.lotteryProb,
						}
					: undefined,
				wrappedPlayerNameLabels({
					awards: p.awards,
					jerseyNumber: p.jerseyNumber,
					pid: p.pid,
					season: p.draft.year,
					skills: p.currentSkills,
					defaultWatch: p.watch,
					firstName: p.firstName,
					firstNameShort: p.firstNameShort,
					lastName: p.lastName,
				}),
				p.pos,
				wrappedDraftAbbrev(
					{
						originalTid: p.draft.originalTid,
						tid: p.draft.tid,
					},
					teamInfoCache,
				),
				p.draft.age,
				showRatings ? p.draft.ovr : null,
				showRatings ? p.draft.pot : null,
				wrappedSkillsBlock({
					className: "skills-alone",
					skills: p.draft.skills,
				}),
				wrappedTeamAbbrevLink({
					tid: p.currentTid,
					abbrev: p.currentAbbrev,
				}),
				wrappedAgeAtDeath(p.currentAge, p.ageAtDeath),
				showRatings ? p.currentOvr : null,
				showRatings ? p.currentPot : null,
				wrappedSkillsBlock({
					className: "skills-alone",
					skills: p.currentSkills,
				}),
				p.peakAge,
				showRatings ? p.peakOvr : null,
				showRatings ? p.peakPot : null,
				wrappedSkillsBlock({ className: "skills-alone", skills: p.peakSkills }),
				...stats.map((stat) => helpers.roundStat(p.careerStats[stat], stat)),
			],
			classNames: {
				"table-danger": p.hof,
				"table-info": p.currentTid === userTid,
			},
		};
	});

	return (
		<>
			<MoreLinks
				type="draft"
				page="draft_team_history"
				draftType={draftType}
				tid={typeof team === "number" ? team : undefined}
			/>

			<p>
				Players currently on your team are{" "}
				<span className="text-info">highlighted in blue</span>. Players in the
				Hall of Fame are <span className="text-danger">highlighted in red</span>
				.
			</p>

			<DataTable
				cols={cols}
				defaultSort={[0, "desc"]}
				defaultStickyCols={2}
				name="DraftTeamHistory"
				rows={rows}
				superCols={superCols}
				pagination
			/>
		</>
	);
};

export default DraftTeamHistory;
