import { DataTable } from "../components/DataTable/index.tsx";
import { MoreLinks } from "../components/MoreLinks.tsx";
import useTitleBar from "../hooks/useTitleBar.tsx";
import { helpers } from "../util/helpers.ts";
import { getCols } from "../../common/getCols.ts";
import type { View } from "../../common/types.ts";
import { wrappedPlayerNameLabels } from "../components/PlayerNameLabels.tsx";
import { wrappedTeamAbbrevLink } from "../components/TeamAbbrevLink.tsx";
import { useLocal } from "../util/local.ts";
import { wrappedActionCell } from "../components/wrappedActionCell.ts";

const playerName = (p?: { pid: number; name: string; count: number }) => {
	if (!p) {
		return {
			value: "",
			sortValue: undefined,
		};
	}

	return wrappedPlayerNameLabels({
		pid: p.pid,
		legacyName: p.name,
		count: p.count,
	});
};

// Player name and team cells, highlighted if the player is on the user's team
const playerAndTeamCells = (
	p: View<"allStarHistory">["allAllStars"][number]["mvp"],
	season: number,
	userTid: number,
) => {
	const classNames = p && p.tid === userTid ? "table-info" : "";

	return [
		{
			...playerName(p),
			classNames,
		},
		{
			...wrappedTeamAbbrevLink({
				tid: p?.tid,
				abbrev: p?.abbrev,
				season,
			}),
			classNames,
		},
	];
};

const getOvertimeText = (overtimes: number) => {
	// Ignore baseball, don't want to worry about numPeriods
	if (__SPORT === "baseball") {
		return "";
	}

	const overtimeText = helpers.overtimeText(overtimes, undefined);
	return overtimeText === "" ? "" : ` (${overtimeText})`;
};

const resultText = ({
	gid,
	overtimes,
	score,
	sPts,
	teamNames,
}: {
	gid?: number;
	overtimes?: number;
	score?: [number, number];
	sPts?: [number, number];
	season: number;
	teamNames: [string, string];
}) => {
	if (gid === undefined || overtimes === undefined || score === undefined) {
		return "???";
	}

	const tw = score[0] >= score[1] ? 0 : 1;
	const tl = tw === 0 ? 1 : 0;

	return `${teamNames[tw]} ${score[tw]}${sPts ? ` (${sPts[tw]})` : ""}, ${teamNames[tl]} ${score[tl]}${sPts ? ` (${sPts[tl]})` : ""}${getOvertimeText(overtimes)}`;
};
const ResultText = ({
	gid,
	overtimes,
	score,
	season,
	sPts,
	teamNames,
}: {
	gid?: number;
	overtimes?: number;
	score?: [number, number];
	season: number;
	sPts?: [number, number];
	teamNames: [string, string];
}) => {
	if (gid === undefined || overtimes === undefined || score === undefined) {
		return "???";
	}

	const tw = score[0] >= score[1] ? 0 : 1;
	const tl = tw === 0 ? 1 : 0;

	return (
		<>
			<a href={helpers.leagueUrl(["game_log", "special", season, gid])}>
				{teamNames[tw]} {score[tw]}
				{sPts ? ` (${sPts[tw]})` : ""}, {teamNames[tl]} {score[tl]}
				{sPts ? ` (${sPts[tl]})` : ""}
			</a>
			{getOvertimeText(overtimes)}
		</>
	);
};

const AllStarHistory = ({ allAllStars }: View<"allStarHistory">) => {
	useTitleBar({ title: "All-Star History" });

	const { userTid } = useLocal(["userTid"]);

	const cols = getCols([
		"Season",
		"Result",
		"Captain 1",
		"Team",
		"Captain 2",
		"Team",
		{
			title: "MVP",
			desc: "All-Star MVP",
			sortType: "name",
		},
		"Team",
		...(__SPORT === "basketball"
			? ["Dunk Winner", "Team", "Three-Point Winner", "Team"]
			: []),
		"Links",
	]);

	const rows = allAllStars.map((row) => {
		const rowResultText = resultText(row);

		return {
			key: row.season,
			data: [
				row.season,
				{
					searchValue: rowResultText,
					sortValue: rowResultText,
					value: (
						<ResultText
							gid={row.gid}
							overtimes={row.overtimes}
							score={row.score}
							season={row.season}
							sPts={row.sPts}
							teamNames={row.teamNames}
						/>
					),
				},
				...playerAndTeamCells(row.captain1, row.season, userTid),
				...playerAndTeamCells(row.captain2, row.season, userTid),
				...playerAndTeamCells(row.mvp, row.season, userTid),
				...(__SPORT === "basketball"
					? [
							...playerAndTeamCells(row.dunk, row.season, userTid),
							...playerAndTeamCells(row.three, row.season, userTid),
						]
					: []),
				wrappedActionCell(
					<>
						<a href={helpers.leagueUrl(["all_star", "teams", row.season])}>
							{row.type === "draft" ? "Draft Results" : "View Teams"}
						</a>
						{__SPORT === "basketball" ? (
							<>
								{row.dunk ? (
									<>
										{" "}
										|{" "}
										<a
											href={helpers.leagueUrl(["all_star", "dunk", row.season])}
										>
											Dunk Contest
										</a>
									</>
								) : null}
								{row.three ? (
									<>
										{" "}
										|{" "}
										<a
											href={helpers.leagueUrl([
												"all_star",
												"three",
												row.season,
											])}
										>
											Three-Point Contest
										</a>
									</>
								) : null}
							</>
						) : null}
					</>,
				),
			],
		};
	});

	const pagination = rows.length > 100;

	return (
		<>
			<MoreLinks type="league" page="all_star_history" />

			<DataTable
				cols={cols}
				defaultSort={[0, "desc"]}
				defaultStickyCols={window.mobile ? 0 : 1}
				name="AllStarHistory"
				pagination={pagination}
				rows={rows}
			/>
		</>
	);
};

export default AllStarHistory;
