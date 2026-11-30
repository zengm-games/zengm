import { PLAYER } from "../../common/constants.ts";
import { isAllStarTeamInGame } from "../../common/specialGames.ts";
import { helpers } from "../util/helpers.ts";

type Props = {
	// tid and abbrev are undefined for rows from seasons with no stats
	tid: number | undefined;
	abbrev: string | undefined;
	className?: string;

	// For a team in a game, so All-Star teams can be identified (they share tids with free agents and undrafted players)
	oppTid?: number;
} &
	// Which team page a real team links to. team_history covers all seasons, so it takes no season.
	(
		| {
				page?: "roster";
				season?: number;
		  }
		| {
				page: "team_history";
				season?: never;
		  }
	);

export const TeamAbbrevLink = (props: Props) => {
	const { tid, abbrev, className, oppTid, season } = props;

	if (!abbrev || tid === undefined) {
		return null;
	}

	if (oppTid !== undefined && isAllStarTeamInGame(tid, oppTid)) {
		if (season === undefined) {
			return <span className={className}>{abbrev}</span>;
		}

		return (
			<a
				className={className}
				href={helpers.leagueUrl(["all_star", "teams", season])}
			>
				{abbrev}
			</a>
		);
	}

	if (tid === PLAYER.DOES_NOT_EXIST) {
		return (
			<span className={className} title="Does Not Exist">
				DNE
			</span>
		);
	}

	if (tid === PLAYER.TOT) {
		return (
			<span
				className={className}
				title={season !== undefined ? `Total for ${season}` : "Total"}
			>
				TOT
			</span>
		);
	}

	let leagueUrlParam: Parameters<typeof helpers.leagueUrl>[0];

	if (tid === PLAYER.FREE_AGENT) {
		leagueUrlParam = ["free_agents"];
	} else if (tid === PLAYER.UNDRAFTED) {
		leagueUrlParam = ["draft_scouting"];
	} else if (tid < 0) {
		// Weird or retired
		return null;
	} else if (props.page === "team_history") {
		leagueUrlParam = ["team_history", `${abbrev}_${tid}`];
	} else {
		leagueUrlParam = ["roster", `${abbrev}_${tid}`, season];
	}

	return (
		<a className={className} href={helpers.leagueUrl(leagueUrlParam)}>
			{abbrev}
		</a>
	);
};

export const wrappedTeamAbbrevLink = (props: Props) => {
	const { tid, abbrev, oppTid } = props;

	let text;
	if (!abbrev || tid === undefined) {
		text = undefined;
	} else if (oppTid !== undefined && isAllStarTeamInGame(tid, oppTid)) {
		text = abbrev;
	} else if (tid === PLAYER.DOES_NOT_EXIST) {
		text = "DNE";
	} else if (tid === PLAYER.TOT) {
		text = "TOT";
	} else if (tid === PLAYER.FREE_AGENT || tid === PLAYER.UNDRAFTED) {
		// Rendered as a link with abbrev, like a real team
		text = abbrev;
	} else if (tid < 0) {
		text = undefined;
	} else {
		text = abbrev;
	}

	return {
		value: <TeamAbbrevLink {...props} />,
		sortValue: text,
		searchValue: text,
	};
};
