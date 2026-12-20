import clsx from "clsx";
import { HelpPopover } from "./HelpPopover.tsx";
import { RecommendedCount } from "./RecommendedCount.tsx";
import { bySport } from "../../common/sportFunctions.ts";
import { useLocal } from "../util/local.ts";
import { toggleRosterCompositionMenu } from "../util/rosterCompositionMenu.ts";

// Positions in each column. null is a blank line, to separate groups of positions.
const COLUMNS = bySport<(string | null)[][]>({
	baseball: [
		["SP", "RP", null, "C"],
		["1B", "2B", "3B", "SS"],
		["LF", "CF", "RF"],
	],
	basketball: [],
	football: [
		["QB", "RB", "WR", "TE"],
		["OL", null, "K", "P"],
		["DL", "LB", "CB", "S"],
	],
	hockey: [
		["C", "D"],
		["W", "G"],
	],
});

const HelpText = () => {
	const example = bySport({
		baseball: { pos: "SS", plural: "shortstops", silly: "catchers" },
		basketball: { pos: "?", plural: "?", silly: "?" },
		football: { pos: "QB", plural: "quarterbacks", silly: "punters" },
		hockey: { pos: "G", plural: "goalies", silly: "goalies" },
	});

	return (
		<>
			<p>
				This shows the number of players you have at each position, compared to
				the recommended number. For example, if you see:
			</p>
			<p>{example.pos}: 2/3</p>
			<p>
				That means you have two {example.plural}, but it is recommended you have
				three.
			</p>
			<p>
				You don't have to follow these recommendations. You can make an entire
				team of {example.silly} if you want. But if your roster is too
				unbalanced, your team may not perform very well, particularly when there
				are injuries and you have to go deep into your bench.
			</p>
		</>
	);
};

const DetailsButton = () => {
	const { popup } = useLocal(["popup"]);

	// No navbar in popup windows, so there is no menu to open
	if (popup) {
		return null;
	}

	return (
		<button
			type="button"
			className="btn btn-secondary btn-xs mt-2"
			onClick={toggleRosterCompositionMenu}
		>
			<span className="glyphicon glyphicon-th-list" /> Details
		</button>
	);
};

// Always visible summary of how many players a team has at each position. See NavBarRosterComposition for the more detailed version, available from anywhere.
export const InlineRosterComposition = ({
	className,
	players,
	userTeam,
}: {
	className?: string;
	players: {
		ratings: {
			pos: string;
		};
	}[];
	// The menu in the navbar is only for the user's team, so only link to it when that's the team shown here
	userTeam: boolean;
}) => {
	// Positions don't matter much in basketball
	if (__SPORT === "basketball") {
		return null;
	}

	return (
		<div className={clsx("text-nowrap", className)}>
			<b>
				Roster Composition{" "}
				<HelpPopover title="Roster Composition">
					<HelpText />
				</HelpPopover>
			</b>
			<div className="mt-2 d-flex gap-4">
				{COLUMNS.map((positions, i) => (
					<div key={i}>
						{positions.map((pos, j) => (
							<div key={j}>
								{pos === null ? (
									<br />
								) : (
									<RecommendedCount
										count={players.filter((p) => p.ratings.pos === pos).length}
										pos={pos}
										showPos
									/>
								)}
							</div>
						))}
					</div>
				))}
			</div>
			{userTeam ? <DetailsButton /> : null}
		</div>
	);
};
