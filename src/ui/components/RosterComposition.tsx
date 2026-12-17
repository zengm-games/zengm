import clsx from "clsx";
import { Fragment, type CSSProperties, type ReactNode } from "react";
import { ContractAmount } from "./contract.tsx";
import { HelpPopover } from "./HelpPopover.tsx";
import { PlayerNameLabels } from "./PlayerNameLabels.tsx";
import { POSITION_COUNTS, TEAM_OVR_RANK_KEYS } from "../../common/constants.ts";
import { getCols } from "../../common/getCols.ts";
import { bySport } from "../../common/sportFunctions.ts";
import type {
	RosterComposition as RosterCompositionType,
	RosterCompositionGroup,
	RosterCompositionPlayer,
} from "../../common/types.ts";
import { gradientStyleFactory } from "../util/gradientStyleFactory.ts";
import { helpers } from "../util/helpers.ts";

// The descs in getCols are title case. Keeps acronyms like "IQ".
const toSentenceCase = (text: string) => {
	// Safari 16.4 lookbehind assertion support and then can use the simpler version
	/*return text.replaceAll(/(?<=.)\b[A-Z][a-z]+\b/g, (word) =>
		word.toLowerCase(),
	);*/
	return text.replaceAll(/\b[A-Z][a-z]+\b/g, (word, offset: number) =>
		offset === 0 ? word : word.toLowerCase(),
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

const getGroupName = (group: RosterCompositionGroup) => {
	switch (group.type) {
		case "starters":
			return group.players.length === 1 ? "Starter" : "Starters";
		case "line":
			return `Line ${group.number}`;
		case "pair":
			return `Pair ${group.number}`;
		case "bench":
			return "Bench";
	}
};

// Lines and pairs are just numbers, since there are several of them in a row
const getGroupPrefix = (group: RosterCompositionGroup) => {
	switch (group.type) {
		case "starters":
			return "S";
		case "bench":
			return "B";
		default:
			return "";
	}
};

// Tooltip in RankKeyList, which needs to say which position/rating it is
const getGroupRankTooltip = (label: string, group: RosterCompositionGroup) => {
	return `${label} ${getGroupName(group).toLowerCase()} rank: ${helpers.ordinal(group.rank)}`;
};

const strengthStyle = gradientStyleFactory(-1, 0, 0, 1);

// A rank, colored by strength rather than rank so positions/ratings that matter more to team ovr get stronger colors
const Rank = ({
	children,
	className,
	group,
	title,
}: {
	children: ReactNode;
	className?: string;
	group: RosterCompositionGroup;
	title?: string;
}) => {
	return (
		<span
			className={clsx("px-1 rounded", className)}
			style={strengthStyle(group.strength)}
			title={title}
		>
			{children}
		</span>
	);
};

// In RankKeyList, like "S9". Stretched to the width of its column and centered, like a table cell.
const ShortRank = ({
	group,
	label,
}: {
	group: RosterCompositionGroup;
	label: string;
}) => {
	return (
		<Rank
			className="text-center"
			group={group}
			title={getGroupRankTooltip(label, group)}
		>
			{getGroupPrefix(group)}
			{group.rank}
		</Rank>
	);
};

// Header in DepthDetails, like "Starters: 9th". The title already says which position/rating it is.
const DepthHeader = ({
	className,
	group,
}: {
	className?: string;
	group: RosterCompositionGroup;
}) => {
	return (
		<b className={className} style={FULL_WIDTH}>
			{getGroupName(group)}:{" "}
			<Rank group={group}>{helpers.ordinal(group.rank)}</Rank>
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
				<PlayerNameLabels injury={p.injury} legacyName={p.name} pid={p.pid} />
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

	// Chrome 117 and Safari 16 subgrid support and then can remove these. Browsers without it ignore gridTemplateColumns above and use these equal width columns instead, which still line up between rows. No effect in browsers with subgrid.
	gridAutoFlow: "column",
	gridAutoColumns: "1fr",
	columnGap: "inherit",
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

// The grids don't wrap, so if they're wider than their container (like a modal on a phone), they scroll rather than overflow. The grid scrolls itself rather than a wrapper, so the list's negative margins still reach the edges of the popover/modal.
const SCROLL_CLASS_NAME = "overflow-x-auto small-scrollbar";

// A grid rather than a list, so the ratings and contract columns line up for both the starters and the bench
const DepthDetails = ({
	groups,
	rankKey,
}: {
	groups: RosterCompositionGroup[];
	rankKey: string;
}) => {
	const label = getRosterCompositionLabel(rankKey).short;

	return (
		<div
			className={`d-grid ${SCROLL_CLASS_NAME}`}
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
			{groups.map((group, i) => (
				<Fragment key={i}>
					<DepthHeader className={i > 0 ? "mt-2" : undefined} group={group} />
					<DepthRows label={label} players={group.players} />
				</Fragment>
			))}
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
				This shows your team's leaguewide{" "}
				{__SPORT === "basketball" ? "rating" : "position"} rankings, for both
				starters and the bench. For example, if you see:
			</p>
			<p>
				{example} S2 B25{SHOW_RECOMMENDED_COUNT ? " 2/3" : null}
			</p>
			<p>
				That means the team's starting{" "}
				{__SPORT === "basketball" ? "players rank" : `${example} ranks`} 2nd in
				the league{__SPORT === "basketball" ? ` at three point shooting` : ""}{" "}
				and the bench ranks 25th.
			</p>
			{__SPORT === "baseball" ? (
				<p>
					The bench at each position is the top 3 backups (top 5 for RP). The
					same bench player can count at multiple positions.
				</p>
			) : null}
			{__SPORT === "hockey" ? (
				<p>
					For skaters, each line has its own rank. For example, "D 4 7 12 B5"
					means the top defense pair ranks 4th, the second pair 7th, the third
					pair 12th, and the extra defensemen 5th.
				</p>
			) : null}
			{SHOW_RECOMMENDED_COUNT ? (
				<p>
					The "2/3" means the team has two {example}s, but it's recommended to
					have three.
				</p>
			) : null}
			<p>
				Green means better than average and red means worse. Some{" "}
				{__SPORT === "basketball" ? "ratings" : "positions"} are more important
				than others and that is reflected in how bright the colors are, so you
				can tell at a glance where your team is strongest and weakest.
			</p>
			<p>Click a row to see the players.</p>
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
	// Like hockey, where centers have 4 lines and defensemen have 3 pairs
	const maxNumGroups = Math.max(
		...TEAM_OVR_RANK_KEYS.map(
			(rankKey) => rosterComposition.byKey[rankKey]!.length,
		),
	);

	return (
		<div
			className={`list-group text-nowrap ${SCROLL_CLASS_NAME}`}
			style={{
				...LIST_GROUP_STYLE,
				// Label, ranks, count, and chevron
				gridTemplateColumns: [
					"auto",
					...Array(maxNumGroups).fill("auto"),
					...(SHOW_RECOMMENDED_COUNT ? ["auto"] : []),
					"1fr",
				].join(" "),
			}}
		>
			{TEAM_OVR_RANK_KEYS.map((rankKey) => {
				const groups = rosterComposition.byKey[rankKey]!;
				const bench = groups.at(-1)!;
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
						{groups.slice(0, -1).map((group, i) => (
							<ShortRank key={i} group={group} label={label.short} />
						))}
						{/* Keeps the bench lined up when some rows have fewer groups */}
						{Array.from({ length: maxNumGroups - groups.length }, (_, i) => (
							<span key={`empty-${i}`} />
						))}
						<ShortRank group={bench} label={label.short} />
						{SHOW_RECOMMENDED_COUNT ? (
							<RecommendedCount
								count={groups.reduce(
									(count, group) => count + group.players.length,
									0,
								)}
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
				groups={rosterComposition.byKey[selectedKey]!}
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
