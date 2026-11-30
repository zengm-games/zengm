import { DataTable } from "../components/DataTable/index.tsx";
import { MoreLinks } from "../components/MoreLinks.tsx";
import useTitleBar from "../hooks/useTitleBar.tsx";
import { helpers } from "../util/helpers.ts";
import { getCols } from "../../common/getCols.ts";
import type { View } from "../../common/types.ts";
import { wrappedPlayerNameLabels } from "../components/PlayerNameLabels.tsx";
import { wrappedTeamAbbrevLink } from "../components/TeamAbbrevLink.tsx";
import { useLocal } from "../util/local.ts";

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
		const classNamesCaptain1 =
			row.captain1 && row.captain1.tid === userTid ? "table-info" : "";
		const classNamesCaptain2 =
			row.captain2 && row.captain2.tid === userTid ? "table-info" : "";
		const classNamesMVP =
			row.mvp && row.mvp.tid === userTid ? "table-info" : "";
		const classNamesDunk =
			row.dunk && row.dunk.tid === userTid ? "table-info" : "";
		const classNamesThree =
			row.three && row.three.tid === userTid ? "table-info" : "";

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
				{
					...playerName(row.captain1),
					classNames: classNamesCaptain1,
				},
				{
					...wrappedTeamAbbrevLink({
						tid: row.captain1?.tid,
						abbrev: row.captain1?.abbrev,
						season: row.season,
					}),
					classNames: classNamesCaptain1,
				},
				{
					...playerName(row.captain2),
					classNames: classNamesCaptain2,
				},
				{
					...wrappedTeamAbbrevLink({
						tid: row.captain2?.tid,
						abbrev: row.captain2?.abbrev,
						season: row.season,
					}),
					classNames: classNamesCaptain2,
				},
				{
					...playerName(row.mvp),
					classNames: classNamesMVP,
				},
				{
					...wrappedTeamAbbrevLink({
						tid: row.mvp?.tid,
						abbrev: row.mvp?.abbrev,
						season: row.season,
					}),
					classNames: classNamesMVP,
				},
				...(__SPORT === "basketball"
					? [
							{
								...playerName(row.dunk),
								classNames: classNamesDunk,
							},
							{
								...wrappedTeamAbbrevLink({
									tid: row.dunk?.tid,
									abbrev: row.dunk?.abbrev,
									season: row.season,
								}),
								classNames: classNamesDunk,
							},
							{
								...playerName(row.three),
								classNames: classNamesThree,
							},
							{
								...wrappedTeamAbbrevLink({
									tid: row.three?.tid,
									abbrev: row.three?.abbrev,
									season: row.season,
								}),
								classNames: classNamesThree,
							},
						]
					: []),
				{
					value: (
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
												href={helpers.leagueUrl([
													"all_star",
													"dunk",
													row.season,
												])}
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
						</>
					),
					searchValue: undefined,
					sortValue: undefined,
				},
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
