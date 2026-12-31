import { wrappedPlayerNameLabels } from "../../components/PlayerNameLabels.tsx";
import { helpers } from "../../util/helpers.ts";
import { getCols } from "../../../common/getCols.ts";
import type { View } from "../../../common/types.ts";
import {
	DEPTH_CHART_DEFAULT_POS,
	DEPTH_CHART_NAME,
} from "../../../common/constants.ts";
import { wrappedContract } from "../../components/contract.tsx";
import { DataTable } from "../../components/DataTable/index.tsx";
import {
	ratingWithChangeCol,
	wrappedRatingWithChange,
} from "../../components/RatingWithChange.tsx";
import { useLocal } from "../../util/local.ts";

const StartingLineup = ({
	numPlayersOnCourt,
	starters,
	startersStats,
	teamUrlPart,
}: Pick<
	View<"leagueDashboard">,
	"numPlayersOnCourt" | "starters" | "startersStats"
> & {
	teamUrlPart: string;
}) => {
	const { challengeNoRatings } = useLocal(["challengeNoRatings"]);

	const cols = getCols(
		[
			"Name",
			"Pos",
			"Age",
			"stat:yearsWithTeam",
			"Ovr",
			"Pot",
			"Contract",
			...startersStats.map((stat) => `stat:${stat}`),
		],
		{
			Ovr: ratingWithChangeCol,
			Pot: ratingWithChangeCol,
		},
	);

	const rows = starters.map((p) => {
		return {
			key: p.pid,
			data: [
				wrappedPlayerNameLabels({
					injury: p.injury,
					jerseyNumber: p.jerseyNumber,
					pid: p.pid,
					skills: p.ratings.skills,
					defaultWatch: p.watch,
					firstName: p.firstName,
					firstNameShort: p.firstNameShort,
					lastName: p.lastName,
					awards: p.awards,
				}),
				p.ratings.pos,
				p.age,
				p.stats.yearsWithTeam,
				!challengeNoRatings
					? wrappedRatingWithChange(p.ratings.ovr, p.ratings.dovr)
					: null,
				!challengeNoRatings
					? wrappedRatingWithChange(p.ratings.pot, p.ratings.dpot)
					: null,
				wrappedContract(p),
				...startersStats.map((stat) => helpers.roundStat(p.stats[stat], stat)),
			],
		};
	});

	return (
		<>
			<DataTable
				className="mb-0"
				cols={cols}
				controls="menu"
				// Keep the lineup order
				defaultSort="disableSort"
				defaultStickyCols={1}
				name="LeagueDashboard:StartingLineup"
				rows={rows}
				title={
					<h2>
						{(__SPORT === "basketball" &&
							numPlayersOnCourt >= starters.length) ||
						(__SPORT === "hockey" && numPlayersOnCourt === starters.length)
							? "Starting Lineup"
							: "Top Players"}
					</h2>
				}
			/>
			<div />
			{DEPTH_CHART_NAME ? (
				<a
					href={helpers.leagueUrl([
						"depth",
						DEPTH_CHART_DEFAULT_POS,
						teamUrlPart,
					])}
				>
					» {DEPTH_CHART_NAME}
				</a>
			) : (
				<a href={helpers.leagueUrl(["roster", teamUrlPart])}>» Full Roster</a>
			)}
		</>
	);
};

export default StartingLineup;
