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

// Shared by TeamAbbrevLink and wrappedTeamAbbrevLink, so the rendered text and the sort/search text can't get out of sync. undefined means render nothing, and no href means render plain text.
const getTeamAbbrevLinkInfo = (
	props: Props,
):
	| {
			text: string;
			title?: string;
			href?: Parameters<typeof helpers.leagueUrl>[0];
	  }
	| undefined => {
	const { tid, abbrev, oppTid, season } = props;

	if (!abbrev || tid === undefined) {
		return;
	}

	if (oppTid !== undefined && isAllStarTeamInGame(tid, oppTid)) {
		return {
			text: abbrev,
			href: season !== undefined ? ["all_star", "teams", season] : undefined,
		};
	}

	if (tid === PLAYER.DOES_NOT_EXIST) {
		return {
			text: "DNE",
			title: "Does Not Exist",
		};
	}

	if (tid === PLAYER.TOT) {
		return {
			text: "TOT",
			title: season !== undefined ? `Total for ${season}` : "Total",
		};
	}

	if (tid === PLAYER.FREE_AGENT) {
		return {
			text: abbrev,
			href: ["free_agents"],
		};
	}

	if (tid === PLAYER.UNDRAFTED) {
		return {
			text: abbrev,
			href: ["draft_scouting"],
		};
	}

	if (tid < 0) {
		// Weird or retired
		return;
	}

	if (props.page === "team_history") {
		return {
			text: abbrev,
			href: ["team_history", `${abbrev}_${tid}`],
		};
	}

	return {
		text: abbrev,
		href: ["roster", `${abbrev}_${tid}`, season],
	};
};

export const TeamAbbrevLink = (props: Props) => {
	const info = getTeamAbbrevLinkInfo(props);

	if (!info) {
		return null;
	}

	if (info.href === undefined) {
		return (
			<span className={props.className} title={info.title}>
				{info.text}
			</span>
		);
	}

	return (
		<a className={props.className} href={helpers.leagueUrl(info.href)}>
			{info.text}
		</a>
	);
};

export const wrappedTeamAbbrevLink = (props: Props) => {
	const text = getTeamAbbrevLinkInfo(props)?.text;

	return {
		value: <TeamAbbrevLink {...props} />,
		sortValue: text,
		searchValue: text,
	};
};
