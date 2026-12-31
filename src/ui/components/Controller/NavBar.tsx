import { Nav, Navbar } from "react-bootstrap";
import { PHASE } from "../../../common/constants.ts";
import { helpers } from "../../util/helpers.ts";
import { localActions, useLocal } from "../../util/local.ts";
import { useViewData } from "../../util/viewManager.tsx";
import DropdownLinks from "../DropdownLinks.tsx";
import LogoAndText from "../LogoAndText.tsx";
import { NavBarRosterComposition } from "./NavBarRosterComposition.tsx";
import PlayMenu from "../PlayMenu.tsx";
import { menuItems } from "../../util/menuItems.tsx";
import type { MenuItemHeader, Phase } from "../../../common/types.ts";
import type { LeagueUrlParts } from "../../router/types.ts";

const IS_APPLE = /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);

const PRIMARY_MENUS = ["League", "Team", "Players", "Stats"];

const primaryMenuItems = menuItems.filter((menuItem) => {
	if (menuItem.type === "header") {
		return PRIMARY_MENUS.includes(menuItem.long);
	}
	return Boolean(menuItem.nonLeague && !menuItem.commandPaletteOnly);
});

const toolsItem = menuItems.find(
	(menuItem): menuItem is MenuItemHeader =>
		menuItem.type === "header" && menuItem.long === "Tools",
);
const helpItem = menuItems.find(
	(menuItem): menuItem is MenuItemHeader =>
		menuItem.type === "header" && menuItem.long === "Help",
);

const moreMenuItems: MenuItemHeader[] = [];
if (toolsItem || helpItem) {
	moreMenuItems.push({
		type: "header",
		long: "?",
		short: "?",
		league: true,
		nonLeague: true,
		children: [
			...(helpItem
				? [{ type: "text" as const, text: "Help" }, ...helpItem.children]
				: []),
			...(toolsItem
				? [{ type: "text" as const, text: "Tools" }, ...toolsItem.children]
				: []),
		],
	});
}

const ContextBlock = () => {
	const {
		liveGameInProgress,
		phase,
		phaseText,
		statusText,
		teamInfoCache,
		userTid,
	} = useLocal([
		"liveGameInProgress",
		"phase",
		"phaseText",
		"statusText",
		"teamInfoCache",
		"userTid",
	]);

	// Hide phase and status, to prevent revealing that the playoffs has ended, thus spoiling a 3-0/3-1/3-2 finals
	// game. This is needed because game sim happens before the results are displayed in liveGame.
	const text = liveGameInProgress
		? "Live game · in progress"
		: `${phaseText} · ${statusText}`;

	const urls: Record<Phase, LeagueUrlParts> = {
		[PHASE.EXPANSION_DRAFT]: ["draft"],
		[PHASE.FANTASY_DRAFT]: ["draft"],
		[PHASE.PRESEASON]: ["roster"],
		[PHASE.REGULAR_SEASON]: ["roster"],
		[PHASE.AFTER_TRADE_DEADLINE]: ["roster"],
		[PHASE.PLAYOFFS]: ["playoffs"],
		// Hack because we don't know repeatSeason and draftType, see updatePhase
		[PHASE.DRAFT_LOTTERY]: phaseText.includes("after playoffs")
			? ["draft_scouting"]
			: ["draft_lottery"],
		[PHASE.DRAFT]: ["draft"],
		[PHASE.AFTER_DRAFT]: ["draft_history"],
		[PHASE.RESIGN_PLAYERS]: ["negotiation"],
		[PHASE.FREE_AGENCY]: ["free_agents"],
	};
	const urlParts = urls[phase];

	const team = teamInfoCache[userTid];
	const teamName = team ? `${team.region} ${team.name}` : "League";

	return (
		<a href={helpers.leagueUrl(urlParts)} className="nav-context">
			<span className="nav-context-top">{teamName}</span>
			<span className="nav-context-sub">{text}</span>
		</a>
	);
};

export const NavBar = ({ updating }: { updating: boolean }) => {
	const {
		lid,
		godMode,
		gold,
		sidebarOpen,
		spectator,
		playMenuOptions,
		popup,
		username,
	} = useLocal([
		"lid",
		"godMode",
		"gold",
		"sidebarOpen",
		"spectator",
		"playMenuOptions",
		"popup",
		"username",
	]);
	const viewInfo = useViewData();

	// Checking lid too helps with some flicker
	const inLeague = viewInfo?.inLeague && lid !== undefined;

	if (popup) {
		return <div />;
	}

	const userBlock = username ? (
		<Nav.Link href="/account" aria-label="Account">
			<span className="glyphicon glyphicon-user" />{" "}
			<span className="d-none d-lg-inline">{username}</span>
		</Nav.Link>
	) : (
		<Nav.Link href="/account/login_or_register" aria-label="Login/Register">
			<span className="glyphicon glyphicon-user" />{" "}
			<span className="d-none d-lg-inline">Login/Register</span>
		</Nav.Link>
	);

	return (
		<Navbar
			bg="light"
			expand="sm"
			fixed="top"
			className="navbar-border flex-nowrap"
		>
			<div className="container-fluid">
				<button
					className="navbar-toggler me-2 d-block"
					onClick={() => {
						localActions.setSidebarOpen(!sidebarOpen);
					}}
					type="button"
					aria-label="Toggle navigation"
				>
					<span className="navbar-toggler-icon" />
				</button>
				<LogoAndText gold={gold} inLeague={inLeague} updating={updating} />
				{inLeague ? (
					<>
						<span className="nav-divider d-none d-md-block" />
						<div className="d-none d-md-flex">
							<ContextBlock />
						</div>
						<Nav navbar>
							<PlayMenu
								lid={lid}
								spectator={spectator}
								options={playMenuOptions}
							/>
						</Nav>
					</>
				) : null}
				<div className="nav-primary d-none d-md-flex">
					<DropdownLinks
						godMode={godMode}
						inLeague={inLeague}
						lid={lid}
						menuItems={primaryMenuItems}
					/>
				</div>
				<div className="flex-grow-1" />
				{inLeague ? <NavBarRosterComposition /> : null}
				<div className="nav-right d-flex align-items-center">
					<button
						type="button"
						className="nav-search d-none d-md-inline-flex"
						aria-label="Search"
						onClick={() => {
							window.dispatchEvent(new CustomEvent("openCommandPalette"));
						}}
					>
						<svg
							viewBox="0 0 16 16"
							fill="none"
							stroke="currentColor"
							strokeWidth="1.8"
							aria-hidden="true"
						>
							<circle cx="7" cy="7" r="4.6" />
							<path d="m10.6 10.6 3.4 3.4" />
						</svg>
						<span>Search</span>
						<kbd>{IS_APPLE ? "⌘K" : "Ctrl K"}</kbd>
					</button>
					<div className="d-none d-sm-flex">
						<DropdownLinks
							className="nav-more"
							godMode={godMode}
							hideTitle
							inLeague={inLeague}
							lid={lid}
							menuItems={moreMenuItems}
						/>
					</div>
					<Nav id="top-user-block" navbar>
						<Nav.Item>{userBlock}</Nav.Item>
					</Nav>
				</div>
			</div>
		</Navbar>
	);
};
