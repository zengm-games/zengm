import clsx from "clsx";
import { Fragment, type CSSProperties, type ReactNode } from "react";
import { ContractAmount } from "./contract.tsx";
import { HelpPopover } from "./HelpPopover.tsx";
import { InjuryIcon } from "./InjuryIcon.tsx";
import { RatingsStatsPopover } from "./RatingsStatsPopover/index.tsx";
import { POSITION_COUNTS, TEAM_OVR_RANK_KEYS } from "../../common/constants.ts";
import { getCols } from "../../common/getCols.ts";
import { bySport } from "../../common/sportFunctions.ts";
import type {
	RosterComposition as RosterCompositionType,
	RosterCompositionPlayer,
} from "../../common/types.ts";
import { gradientStyleFactory } from "../util/gradientStyleFactory.ts";
import { helpers } from "../util/helpers.ts";

// The descs in getCols are title case. Keeps acronyms like "IQ".
const toSentenceCase = (text: string) => {
	return text.replaceAll(/(?<=.)\b[A-Z][a-z]+\b/g, (word) =>
		word.toLowerCase(),
	);
};

const getRosterCompositionLabel = (rankKey: string) => {
	const col = getCols([
		__SPORT === "basketball" ? `rating:${rankKey}` : `pos:${rankKey}`,
	])[0]!;
	const desc = col.desc ?? col.title;

	return {
		short: col.title,
		long: toSentenceCase(desc),
	};
};

// Title for DepthDetails
export const getRankKeyTitle = (rankKey: string) => {
	return `${getRosterCompositionLabel(rankKey).long} rankings`;
};

type DepthRankInfo = Pick<
	RosterCompositionType["byKey"][string],
	| "bench"
	| "benchRank"
	| "benchStrength"
	| "starterRank"
	| "starterStrength"
	| "starters"
>;

const getDepthName = (depth: "starters" | "bench", info: DepthRankInfo) => {
	if (depth === "bench") {
		return "Bench";
	}

	return info.starters.length === 1 ? "Starter" : "Starters";
};

const getDepthRank = (depth: "starters" | "bench", info: DepthRankInfo) => {
	return depth === "starters" ? info.starterRank : info.benchRank;
};

// Tooltip in RankKeyList, which needs to say which position/rating it is
const getDepthRankTooltip = (
	label: string,
	depth: "starters" | "bench",
	info: DepthRankInfo,
) => {
	return `${label} ${getDepthName(depth, info).toLowerCase()} rank: ${helpers.ordinal(getDepthRank(depth, info))}`;
};

const strengthStyle = gradientStyleFactory(-1, 0, 0, 1);

// A rank, colored by strength rather than rank so positions/ratings that matter more to team ovr get stronger colors
const Rank = ({
	children,
	className,
	depth,
	info,
	title,
}: {
	children: ReactNode;
	className?: string;
	depth: "starters" | "bench";
	info: DepthRankInfo;
	title?: string;
}) => {
	const strength =
		depth === "starters" ? info.starterStrength : info.benchStrength;

	return (
		<span
			className={clsx("px-1 rounded", className)}
			style={strengthStyle(strength)}
			title={title}
		>
			{children}
		</span>
	);
};

// In RankKeyList, like "S9". Stretched to the width of its column and centered, like a table cell.
const ShortRank = ({
	depth,
	info,
	label,
}: {
	depth: "starters" | "bench";
	info: DepthRankInfo;
	label: string;
}) => {
	return (
		<Rank
			className="text-center"
			depth={depth}
			info={info}
			title={getDepthRankTooltip(label, depth, info)}
		>
			{depth === "starters" ? "S" : "B"}
			{getDepthRank(depth, info)}
		</Rank>
	);
};

// Header in DepthDetails, like "Starters: 9th". The title already says which position/rating it is.
const DepthHeader = ({
	className,
	depth,
	info,
}: {
	className?: string;
	depth: "starters" | "bench";
	info: DepthRankInfo;
}) => {
	return (
		<b className={className} style={FULL_WIDTH}>
			{getDepthName(depth, info)}:{" "}
			<Rank depth={depth} info={info}>
				{helpers.ordinal(getDepthRank(depth, info))}
			</Rank>
		</b>
	);
};

// Only in baseball can players at a position have a different main position, because the bench at each position comes from all bench players
const SHOW_PLAYER_POS = __SPORT === "baseball";

const DepthRows = ({
	label,
	players,
}: {
	label: string;
	players: RosterCompositionPlayer[];
}) => {
	if (players.length === 0) {
		return <div style={FULL_WIDTH}>None</div>;
	}

	return players.map((p) => (
		<Fragment key={p.pid}>
			<div className="text-nowrap">
				<a href={helpers.leagueUrl(["player", p.pid])}>{p.name}</a>
				<InjuryIcon injury={p.injury} />
				<span className="ms-1">
					<RatingsStatsPopover pid={p.pid} />
				</span>
			</div>
			{SHOW_PLAYER_POS ? (
				<div className="text-nowrap" title="Main position">
					{p.pos}
				</div>
			) : null}
			{__SPORT === "basketball" ? (
				<div className="text-end text-nowrap">
					{p.value} {label}
				</div>
			) : null}
			<div className="text-end text-nowrap">
				{p.ovr}/{p.pot}
			</div>
			<div className="text-end text-nowrap">
				{p.age} <span title="Years Old">yo</span>
			</div>
			<div className="text-end text-nowrap">
				<ContractAmount fixedDecimals hangingAsterisk p={p} />
			</div>
		</Fragment>
	));
};

// Compared to POSITION_COUNTS. Not in basketball, where everything is by rating rather than position, or baseball, where bench players are shared between positions so the number of players at a position doesn't mean much.
const SHOW_RECOMMENDED_COUNT = bySport({
	baseball: false,
	basketball: false,
	football: true,
	hockey: true,
});

// Rows use the body text color, blend into the popover background, and have no borders or rounded corners, so only the hover/focus highlight and chevron mark them as clickable. Rows are as wide as the popover/modal, with padding matching the popover/modal padding, so the highlight reaches the border while the text lines up with the title.
// The rows share columns (with subgrid), so the label, ranks, and counts line up like a table
const LIST_GROUP_STYLE = {
	display: "grid",
	gridTemplateColumns: SHOW_RECOMMENDED_COUNT
		? "auto auto auto auto 1fr"
		: "auto auto auto 1fr",
	columnGap: "0.5rem",
	"--bs-list-group-action-color": "var(--bs-body-color)",
	"--bs-list-group-bg": "transparent",
	"--bs-list-group-border-radius": "0",
	"--bs-list-group-border-width": "0",
	// Rendered in either a popover (desktop) or a modal (mobile)
	"--bs-list-group-item-padding-x":
		"var(--bs-popover-body-padding-x, var(--bs-modal-padding))",
	marginInline: "calc(-1 * var(--bs-list-group-item-padding-x))",
} as CSSProperties;

const ROW_STYLE = {
	display: "grid",
	gridColumn: "1 / -1",
	gridTemplateColumns: "subgrid",
};

// In the last column, which takes up any extra width
const CHEVRON_STYLE = {
	justifySelf: "end",
};

// Spans all columns of the grid in DepthDetails
const FULL_WIDTH = {
	gridColumn: "1 / -1",
};

const RecommendedCount = ({ count, pos }: { count: number; pos: string }) => {
	const target = Math.floor(POSITION_COUNTS[pos]!);

	return (
		<span
			className={
				count === 0 || count / target < 2 / 3 ? "text-danger" : undefined
			}
			title="Number of players, compared to the recommended number"
		>
			{count}/{target}
		</span>
	);
};

// A grid rather than a list, so the ratings and contract columns line up for both the starters and the bench
const DepthDetails = ({
	info,
	rankKey,
}: {
	info: RosterCompositionType["byKey"][string];
	rankKey: string;
}) => {
	const label = getRosterCompositionLabel(rankKey).short;

	return (
		<div
			className="d-grid"
			style={{
				// Name, then main position in baseball, rating in basketball, ovr/pot, age, and contract
				gridTemplateColumns: [
					"1fr",
					...(SHOW_PLAYER_POS ? ["auto"] : []),
					...(__SPORT === "basketball" ? ["auto"] : []),
					"auto auto auto",
				].join(" "),
				columnGap: "1rem",
			}}
		>
			<DepthHeader depth="starters" info={info} />
			<DepthRows label={label} players={info.starters} />
			<DepthHeader className="mt-2" depth="bench" info={info} />
			<DepthRows label={label} players={info.bench} />
		</div>
	);
};

const HelpText = () => {
	const example = bySport({
		baseball: "SS",
		basketball: "3Pt",
		football: "QB",
		hockey: "G",
	});

	return (
		<>
			<p>
				This shows how the team ranks in the league at each{" "}
				{__SPORT === "basketball" ? "rating" : "position"}, separately for the
				starters and the bench. For example, if you see:
			</p>
			<p>
				{example} S2 B25{SHOW_RECOMMENDED_COUNT ? " 2/3" : null}
			</p>
			<p>
				That means the team's starting{" "}
				{__SPORT === "basketball" ? "players rank" : `${example}s rank`} 2nd in
				the league{__SPORT === "basketball" ? ` at ${example}` : ""}, but the
				bench ranks 25th. Better backups count more than worse ones, because
				they're more likely to play when there are injuries.
			</p>
			{__SPORT === "baseball" ? (
				<p>
					The bench at each position is the top 3 backups there (top 5 for RP),
					so the same bench player can count at several positions.
				</p>
			) : null}
			{SHOW_RECOMMENDED_COUNT ? (
				<p>
					The team has two {example}s, but it's recommended to have three. If
					the roster is too unbalanced, the team may not perform very well,
					particularly when there are injuries.
				</p>
			) : null}
			{__SPORT === "basketball" ? (
				<p>
					Only the top 10 players by ovr are counted, since they get most of the
					playing time.
				</p>
			) : null}
			<p>
				Green means better than an average team and red means worse. Darker
				colors mean a bigger effect on team ovr, so the{" "}
				{__SPORT === "basketball" ? "ratings" : "positions"} that matter most
				stand out more.
			</p>
			<p>Click any of them to see the players.</p>
		</>
	);
};

export const RosterCompositionTitle = () => {
	return (
		<>
			Roster composition{" "}
			<HelpPopover>
				<HelpText />
			</HelpPopover>
		</>
	);
};

const RankKeyList = ({
	onSelect,
	rosterComposition,
}: {
	onSelect: (rankKey: string) => void;
	rosterComposition: RosterCompositionType;
}) => {
	return (
		<div className="list-group text-nowrap" style={LIST_GROUP_STYLE}>
			{TEAM_OVR_RANK_KEYS.map((rankKey) => {
				const info = rosterComposition.byKey[rankKey]!;
				const label = getRosterCompositionLabel(rankKey);

				return (
					<button
						key={rankKey}
						type="button"
						className="list-group-item list-group-item-action align-items-center py-1"
						style={ROW_STYLE}
						title={label.long}
						onClick={() => {
							onSelect(rankKey);
						}}
					>
						<span>{label.short}</span>
						<ShortRank depth="starters" info={info} label={label.short} />
						<ShortRank depth="bench" info={info} label={label.short} />
						{SHOW_RECOMMENDED_COUNT ? (
							<RecommendedCount
								count={info.starters.length + info.bench.length}
								pos={rankKey}
							/>
						) : null}
						<span
							className="glyphicon glyphicon-menu-right text-body-secondary small ms-2"
							style={CHEVRON_STYLE}
							aria-hidden="true"
						/>
					</button>
				);
			})}
		</div>
	);
};

// The list of positions (or ratings in basketball), or the details of one of them after it's clicked. Controlled, so the parent can also show a title only for the list.
export const RosterCompositionBody = ({
	onSelect,
	rosterComposition,
	selectedKey,
}: {
	onSelect: (rankKey: string | undefined) => void;
	rosterComposition: RosterCompositionType;
	selectedKey: string | undefined;
}) => {
	if (selectedKey === undefined) {
		return (
			<RankKeyList rosterComposition={rosterComposition} onSelect={onSelect} />
		);
	}

	return (
		<>
			<DepthDetails
				info={rosterComposition.byKey[selectedKey]!}
				rankKey={selectedKey}
			/>
			<button
				type="button"
				className="btn btn-link p-0 border-0 mt-2"
				onClick={() => {
					onSelect(undefined);
				}}
			>
				Back
			</button>
		</>
	);
};
