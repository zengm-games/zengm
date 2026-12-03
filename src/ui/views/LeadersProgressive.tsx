import useTitleBar from "../hooks/useTitleBar.tsx";
import { dropdownOptions } from "../hooks/useDropdownOptions.tsx";
import { helpers } from "../util/helpers.ts";
import { getCols } from "../../common/getCols.ts";
import {
	DataTable,
	type DataTableCell,
} from "../components/DataTable/index.tsx";
import { MoreLinks } from "../components/MoreLinks.tsx";
import type { View } from "../../common/types.ts";
import { LeadersTopText } from "./Leaders.tsx";
import { formatStatsDropdown } from "./LeadersYears.tsx";
import { wrappedPlayerNameLabels } from "../components/PlayerNameLabels.tsx";
import type { DataTableRow } from "../components/DataTable/index.tsx";
import { wrappedLink } from "../components/wrappedLink.tsx";
import { wrappedActionCell } from "../components/wrappedActionCell.ts";

const LeadersProgressive = ({
	allLeaders,
	playoffs,
	stat,
	stats,
	statType,
}: View<"leadersProgressive">) => {
	useTitleBar({
		title: "Progressive Leaders",
		dropdown: {
			fields: [
				{
					key: "stat",
					label: "Stat",
					options: formatStatsDropdown(stats),
					value: stat,
				},
				{
					key: "statType",
					label: "Stat type",
					options: dropdownOptions.statTypesStrict,
					value: statType,
				},
				{
					key: "playoffs",
					label: "Regular season or playoffs",
					options: dropdownOptions.playoffsCombined,
					value: playoffs,
				},
			],
			view: "leadersProgressive",
		},
	});

	const cols = getCols(
		[
			"Season",
			"Name",
			`stat:${stat}`,
			"",
			"Name",
			`stat:${stat}`,
			"",
			"Name",
			`stat:${stat}`,
			"",
			"Name",
			`stat:${stat}`,
		],
		{
			"": {
				sortSequence: [],
			},
		},
	);
	cols[1]!.title = "Year-by-Year";
	cols[4]!.title = "Active";
	cols[7]!.title = "Career";
	cols[10]!.title = "Single Season";

	const totals = statType === "totals";

	const leaderTypes = [
		"yearByYear",
		"active",
		"career",
		"singleSeason",
	] as const;

	const spacer = wrappedActionCell(<div style={{ width: 20 }} />);

	const rows: DataTableRow<"player">[] = allLeaders.map(
		({ season, ...row }) => {
			return {
				key: season,
				metadata: row.yearByYear
					? {
							type: "player",
							pid: row.yearByYear.pid,
							season,
							playoffs,
						}
					: undefined,
				data: [
					row.linkSeason
						? wrappedLink(helpers.leagueUrl(["history", season]), season)
						: season,
					...leaderTypes.flatMap((type, i) => {
						const p = row[type];

						let tableRow: DataTableCell[];
						if (!p) {
							tableRow = [undefined, undefined];
						} else {
							tableRow = [
								{
									...wrappedPlayerNameLabels({
										pid: p.pid,
										season,
										defaultWatch: p.watch,
										skills: p.skills,
										jerseyNumber: p.jerseyNumber,
										firstName: p.firstName,
										firstNameShort: p.firstNameShort,
										lastName: p.lastName,
										count: type === "yearByYear" ? row[type]?.count : undefined,
									}),
									classNames: {
										"table-danger": p.hof,
										"table-info": p.userTeam,
									},
								},
								{
									value: helpers.roundStat(p.stat, stat, totals),
									sortValue: p.stat,
									classNames: {
										"table-danger": p.hof,
										"table-info": p.userTeam,
									},
								},
							];
						}

						if (i !== 0) {
							tableRow.unshift(spacer);
						}

						return tableRow;
					}),
				],
			};
		},
	);

	return (
		<>
			<MoreLinks
				type="leaders"
				page="leaders_progressive"
				playoffs={playoffs}
				season="all"
				statType={statType}
			/>
			<LeadersTopText includeHighlight noHighlightActive />

			{rows.length === 0 ? (
				<p>No data yet.</p>
			) : (
				<DataTable
					cols={cols}
					defaultSort={[0, "asc"]}
					defaultStickyCols={1}
					name="LeadersProgressive"
					nonfluid
					pagination={rows.length > 100}
					rows={rows}
				/>
			)}
		</>
	);
};

export default LeadersProgressive;
