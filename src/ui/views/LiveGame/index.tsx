import clsx from "clsx";
import {
	Component,
	type ChangeEvent,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	memo,
	Fragment,
	type RefObject,
} from "react";
import { TeamLogoInline } from "../../components/TeamLogoInline.tsx";
import useTitleBar from "../../hooks/useTitleBar.tsx";
import { helpers } from "../../util/helpers.ts";
import { toWorker } from "../../util/toWorker.ts";
import type { View } from "../../../common/types.ts";
import { bySport } from "../../../common/sportFunctions.ts";
import { getSeconds } from "../../../common/formatClock.ts";
import { LiveWinProbability } from "../../components/WinProbability.tsx";
import { WinProbabilityChart } from "../../components/WinProbabilityChart.tsx";
import {
	getLiveWinpElapsedSeconds,
	getLiveWinpXDomain,
	getNextLiveWinpSample,
	INITIAL_LIVE_WINP_X_STATE,
	type LiveWinpSample,
} from "../../util/liveWinpChart.ts";
import { local } from "../../util/local.ts";
import useLocalStorageState from "use-local-storage-state";
import { LiveGamePlayback } from "../../util/LiveGamePlayback.ts";
import type { LiveGameEntry } from "../../util/LiveGamePlaybackBase.ts";
import {
	BoxScoreWrapper,
	HeadlineScoreLive,
} from "../../components/BoxScoreWrapper.tsx";
import { useIsStuck } from "../../hooks/useIsStuck.ts";
import { useBlocker } from "../../hooks/useBlocker.ts";
import {
	PlayPauseNext,
	type FastForward,
} from "../../components/PlayPauseNext.tsx";
import { Confetti } from "./Confetti.tsx";
import { BoxScoreRow } from "../../components/BoxScoreRow.tsx";
import { getPeriodName } from "../../../common/getPeriodName.ts";
import {
	TEAM_NUMS_DISPLAY_ORDER,
	teamsInDisplayOrder,
} from "../../util/boxScoreDisplayOrder.ts";
import { updateRecordForGameResult } from "../../../common/updateRecordForGameResult.ts";

type PlayerRowProps = {
	colAlignClasses: (string | undefined)[];
	exhibition?: boolean;
	forceUpdate?: boolean;
	i: number;
	liveGameInProgress?: boolean;
	p: any;
	season: number;
	stats: string[];
};

class PlayerRow extends Component<PlayerRowProps> {
	prevInGame: boolean | undefined;

	// Can't just switch to hooks and React.memo because p is mutated, so there is no way to access the previous value of inGame in the memo callback function
	override shouldComponentUpdate(nextProps: PlayerRowProps) {
		return bySport({
			baseball: true,
			basketball: !!(
				this.prevInGame ||
				nextProps.p.inGame ||
				nextProps.forceUpdate
			),
			football: true,
			hockey: !!(
				this.prevInGame ||
				nextProps.p.inGame ||
				nextProps.p.inPenaltyBox ||
				nextProps.forceUpdate
			),
		});
	}

	override render() {
		const { p, ...props } = this.props;

		// Needed for shouldComponentUpdate because state is mutated so we need to explicitly store the last value
		this.prevInGame = p.inGame;

		const classes = bySport({
			baseball: undefined,
			basketball: clsx({
				"table-warning": p.inGame,
			}),
			football: undefined,
			hockey: clsx({
				"table-warning": p.inGame,
				"table-danger": p.inPenaltyBox,
			}),
		});

		return <BoxScoreRow className={classes} p={p} {...props} />;
	}
}

const onLiveSimOver = () => {
	// Send to worker, rather than doing `localActions.update({ liveGameInProgress: false });`, so it works in all tabs
	toWorker("main", "onLiveSimOver", undefined);
};

type PlayByPlayEntryInfo = LiveGameEntry & {
	key: number;
};

const PlayByPlayEntry = memo(
	({ boxScore, entry }: { boxScore: any; entry: PlayByPlayEntryInfo }) => {
		let scoreBlock = null;
		if (entry.score && entry.score.t !== undefined) {
			const { diff, label, pts, t: scoreT } = entry.score;

			const score = TEAM_NUMS_DISPLAY_ORDER.map((t, i) => (
				<Fragment key={t}>
					{i > 0 ? "-" : null}
					{t === scoreT ? (
						<b>{pts[t]}</b>
					) : (
						<span className="text-body-secondary">{pts[t]}</span>
					)}
				</Fragment>
			));

			if (label === undefined) {
				scoreBlock = score;
			} else {
				// Red if it's bad for the team this entry is about, like a safety or a penalty that takes points away
				const good = diff > 0 && scoreT === entry.t;

				scoreBlock = (
					<>
						<span
							className={`fw-bold ${good ? "text-success" : "text-danger"}`}
						>
							{label}
						</span>{" "}
						{score}
					</>
				);
			}
		}

		return (
			<div className="d-flex">
				{entry.t !== undefined ? (
					<TeamLogoInline
						alt={boxScore.teams[entry.t].abbrev}
						className={clsx("flex-shrink-0", {
							// If there is a time line, then add some margin to the top, looks better.
							// If it's just score and no time, then that's football, and no margin looks more consistent. So don't check score here.
							"mt-1": !entry.textOnly && entry.time,
						})}
						imgURL={boxScore.teams[entry.t].imgURL}
						imgURLSmall={boxScore.teams[entry.t].imgURLSmall}
						includePlaceholderIfNoLogo
					/>
				) : null}
				<div
					className={clsx(
						"flex-grow-1 align-self-center me-2",
						entry.textOnly ? "fw-bold" : undefined,
						entry.t !== undefined ? "ms-2" : undefined,
					)}
				>
					{!entry.textOnly ? (
						<div className="d-flex">
							{entry.time ? (
								<div className="text-body-secondary me-auto">{entry.time}</div>
							) : null}
							{__SPORT === "basketball" ? scoreBlock : null}
						</div>
					) : null}
					{__SPORT === "hockey" ? scoreBlock : null}
					{entry.text}
					{__SPORT !== "basketball" && __SPORT !== "hockey" ? (
						<div>{scoreBlock}</div>
					) : null}
					{entry.outs !== undefined ? (
						<div className="fw-bold text-danger">
							{entry.outs} {helpers.plural("out", entry.outs)}
						</div>
					) : null}
				</div>
			</div>
		);
	},
	() => true,
);

const PlayByPlay = ({
	boxScore,
	entries,
	playByPlayDivRef,
}: {
	boxScore: unknown;
	entries: PlayByPlayEntryInfo[];
	playByPlayDivRef: RefObject<HTMLDivElement | null>;
}) => {
	useEffect(() => {
		const setPlayByPlayDivHeight = () => {
			if (playByPlayDivRef.current) {
				// Keep in sync with .live-game-affix
				if (window.matchMedia("(min-width:768px)").matches) {
					playByPlayDivRef.current.style.height = `${
						window.innerHeight - 113
					}px`;
				} else if (playByPlayDivRef.current.style.height !== "") {
					playByPlayDivRef.current.style.removeProperty("height");
				}
			}
		};

		// Keep height of plays list equal to window
		setPlayByPlayDivHeight();
		window.addEventListener("optimizedResize", setPlayByPlayDivHeight);

		return () => {
			window.removeEventListener("optimizedResize", setPlayByPlayDivHeight);
		};
	}, [playByPlayDivRef]);

	return (
		<div
			className="live-game-playbyplay d-flex flex-column gap-3"
			ref={playByPlayDivRef}
			style={{
				scrollMarginTop: 130,
			}}
		>
			{entries.map((entry) => (
				<PlayByPlayEntry key={entry.key} boxScore={boxScore} entry={entry} />
			))}
		</div>
	);
};

const DEFAULT_SPEED = 7;

const speedToMs = (speed: number) => {
	return 4000 / 1.2 ** speed;
};

const getNavigateWarning = (exhibition: boolean | undefined) => {
	return exhibition
		? "If you navigate away from this page, you won't be able to see this box score again."
		: "If you navigate away from this page, you won't be able to see these play-by-play results again. The results of this game are already final, though.";
};

export const LiveGame = (props: View<"liveGame">) => {
	const [paused, setPaused] = useState(false);
	const pausedRef = useRef(paused);
	const [speed, setSpeed] = useLocalStorageState("live-game-speed", {
		defaultValue: String(DEFAULT_SPEED),
	});
	const speedRef = useRef(Number.parseInt(speed));
	const [playIndex, setPlayIndex] = useState(-1);
	const [started, setStarted] = useState(false);
	const [confetti, setConfetti] = useState<{
		colors?: [string, string, string];
		display: boolean;
	}>({
		display: false,
	});

	const boxScore = useRef<any>(
		props.initialBoxScore ? props.initialBoxScore : {},
	);

	// All state about the playback of the game lives in here. It's created as soon as the game is available, so the first render of the game already has it.
	const playback = useRef<LiveGamePlayback | undefined>(undefined);
	if (!playback.current && props.events) {
		boxScore.current = props.initialBoxScore;
		playback.current = new LiveGamePlayback(
			props.initialBoxScore,
			props.events,
		);
	}

	const playByPlayDiv = useRef<HTMLDivElement | null>(null);
	const componentIsMounted = useRef(false);
	const playbackTimeoutId = useRef<number | undefined>(undefined);

	const playByPlayEntries = useRef<PlayByPlayEntryInfo[]>([]);

	const winpSamples = useRef<LiveWinpSample[]>([]);
	const winpXState = useRef(INITIAL_LIVE_WINP_X_STATE);
	const recordWinpSample = useCallback(
		(elapsedSeconds: number) => {
			const next = getNextLiveWinpSample({
				boxScore: boxScore.current,
				elapsedSeconds,
				homeCourtAdvantage: local.getState().homeCourtAdvantage,
				quarterLength: props.quarterLength,
				sportState: playback.current?.sportState,
				xState: winpXState.current,
			});
			if (next) {
				winpXState.current = next.xState;
				winpSamples.current.push(next.sample);
			}
		},
		[props.quarterLength],
	);

	const navigateWarning = getNavigateWarning(boxScore.current.exhibition);

	const { setDirty } = useBlocker({
		message: navigateWarning,
		initialDirty: true,
	});

	const clearPlaybackTimeout = useCallback(() => {
		window.clearTimeout(playbackTimeoutId.current);
		playbackTimeoutId.current = undefined;
	}, []);

	// Make sure to call setPlayIndex after calling this! Can't be done inside because React is not always smart enough to batch renders
	const processToNextPause = useCallback(
		function processToNextPauseInner(force?: boolean): number {
			const pb = playback.current;
			if (
				!componentIsMounted.current ||
				(pausedRef.current && !force) ||
				!pb ||
				boxScore.current.gameOver
			) {
				return 0;
			}

			const startSeconds = getSeconds(boxScore.current.time);

			const entry = pb.next();
			if (entry) {
				playByPlayEntries.current.unshift({
					...entry,
					key: playByPlayEntries.current.length,
				});
			}

			if (!pb.done) {
				if (!pausedRef.current) {
					clearPlaybackTimeout();
					playbackTimeoutId.current = window.setTimeout(() => {
						processToNextPauseInner();
						setPlayIndex((prev) => prev + 1);
					}, speedToMs(speedRef.current));
				}
			} else {
				// Update team records with result of game
				if (!boxScore.current.exhibition) {
					for (const t of boxScore.current.teams) {
						updateRecordForGameResult(t, boxScore.current, props.otl, 1);

						if (
							props.confetti &&
							boxScore.current.playoffs &&
							t.playoffs &&
							boxScore.current.won.tid === t.tid
						) {
							setConfetti({
								display: true,
								colors: t.colors,
							});
						}
					}
				}

				if (!boxScore.current.exhibition) {
					setDirty(false);
				}
				onLiveSimOver();
			}

			recordWinpSample(
				getLiveWinpElapsedSeconds({
					// Clock before the game over reset to 0:00, so a sudden-death winner does not add the unplayed time
					endSeconds: getSeconds(pb.lastPlayTime),
					gameOver: !!boxScore.current.gameOver,
					overtimes: Math.max(
						0,
						boxScore.current.teams[0].ptsQtrs.length -
							boxScore.current.numPeriods,
					),
					startSeconds,
				}),
			);

			const endSeconds = getSeconds(boxScore.current.time);

			// This is negative when rolling over to a new quarter
			const elapsedSeconds = startSeconds - endSeconds;
			return elapsedSeconds;
		},
		[
			clearPlaybackTimeout,
			props.confetti,
			props.otl,
			recordWinpSample,
			setDirty,
		],
	);

	useEffect(() => {
		componentIsMounted.current = true;

		return () => {
			componentIsMounted.current = false;
			clearPlaybackTimeout();
			onLiveSimOver();
		};
	}, [clearPlaybackTimeout]);

	useEffect(() => {
		if (props.events && !started) {
			winpSamples.current = [];
			winpXState.current = INITIAL_LIVE_WINP_X_STATE;
			recordWinpSample(0);
			setStarted(true);

			clearPlaybackTimeout();
			playbackTimeoutId.current = window.setTimeout(() => {
				processToNextPause();
				setPlayIndex((prev) => prev + 1);
			}, speedToMs(DEFAULT_SPEED));
		}
	}, [
		clearPlaybackTimeout,
		processToNextPause,
		props.events,
		recordWinpSample,
		started,
	]);

	const handleSpeedChange = (event: ChangeEvent<HTMLInputElement>) => {
		const speed = event.target.value;
		setSpeed(speed);
		speedRef.current = Number.parseInt(speed);
	};

	const handlePause = useCallback(() => {
		setPaused(true);
		pausedRef.current = true;
		clearPlaybackTimeout();
	}, [clearPlaybackTimeout]);

	const handlePlay = useCallback(() => {
		setPaused(false);

		// Only restart playback if it was actually paused, otherwise there would be two timers running
		if (pausedRef.current) {
			pausedRef.current = false;
			processToNextPause();
		}

		setPlayIndex((prev) => prev + 1);
	}, [processToNextPause]);

	const handleNextPlay = useCallback(() => {
		processToNextPause(true);
		setPlayIndex((prev) => prev + 1);
	}, [processToNextPause]);

	// The fast forward menu changes when a new period starts. Sum of both teams, because in baseball each team bats in its own half of the inning.
	const { teams } = boxScore.current;
	const numPeriodStarts = teams
		? teams[0].ptsQtrs.length + teams[1].ptsQtrs.length
		: 0;

	const fastForwardMenuItems = useMemo(() => {
		// boxScore is still empty before the game loads, and these all assume it has teams
		if (!started) {
			return [];
		}

		// Plays up to `cutoffs` seconds, or until end of quarter
		const playSeconds = (cutoff: number) => {
			let seconds = 0;
			let numPlays = 0;

			// Stop at shootout, unless we're already in a shootout
			const initialShootout = boxScore.current.shootout;

			while (
				seconds < cutoff &&
				!boxScore.current.gameOver &&
				(initialShootout || !boxScore.current.shootout)
			) {
				const elapsedSeconds = processToNextPause(true);
				numPlays += 1;
				if (elapsedSeconds > 0) {
					seconds += elapsedSeconds;
				} else if (elapsedSeconds < 0) {
					// End of quarter, always stop
					break;
				}
			}
			setPlayIndex((prev) => prev + numPlays);
		};

		const playUntilLastTwoMinutes = () => {
			// No period has started yet early in the game
			const initialQuarter = Math.max(
				1,
				boxScore.current.teams[0].ptsQtrs.length,
			);

			const quartersToPlay =
				initialQuarter >= boxScore.current.numPeriods
					? 0
					: boxScore.current.numPeriods - initialQuarter;
			for (let i = 0; i < quartersToPlay; i++) {
				playSeconds(Infinity);
			}

			const currentSeconds = getSeconds(boxScore.current.time);
			const targetSeconds = 125; // 2 minutes plus 5 seconds, cause can't always be exact
			const secondsToPlay = currentSeconds - targetSeconds;
			if (secondsToPlay > 0) {
				playSeconds(secondsToPlay);
			}
		};

		const playUntilElamEnding = () => {
			let numPlays = 0;
			while (
				boxScore.current.elamTarget === undefined &&
				!boxScore.current.gameOver
			) {
				processToNextPause(true);
				numPlays += 1;
			}
			setPlayIndex((prev) => prev + numPlays);
		};

		const playUntilNextScore = () => {
			const initialPts =
				boxScore.current.teams[0].pts + boxScore.current.teams[1].pts;
			let currentPts = initialPts;
			let numPlays = 0;
			while (
				initialPts === currentPts &&
				!boxScore.current.gameOver &&
				!boxScore.current.shootout
			) {
				processToNextPause(true);
				currentPts =
					boxScore.current.teams[0].pts + boxScore.current.teams[1].pts;
				numPlays += 1;
			}
			setPlayIndex((prev) => prev + numPlays);
		};

		// Sport-specific ways to skip ahead
		const playUntil = (shouldStop: () => boolean) => {
			let numPlays = 0;
			while (!boxScore.current.gameOver) {
				processToNextPause(true);
				numPlays += 1;

				if (shouldStop()) {
					break;
				}
			}
			setPlayIndex((prev) => prev + numPlays);
		};
		const sportFastForwards: FastForward[] = (
			playback.current?.getFastForwards() ?? []
		).map(({ label, keyboardShortcut, start }) => ({
			label,
			keyboardShortcut,
			onClick: () => {
				playUntil(start());
			},
		}));

		// elamTarget check is because clock is set to Infinity in Elam ending, so we can't skip ahead minutes
		let skipMinutes =
			__SPORT === "baseball" ||
			boxScore.current.elamTarget !== undefined ||
			boxScore.current.shootout
				? []
				: [
						{
							minutes: 1,
							keyboardShortcut: "o",
						},
						{
							minutes: helpers.bound(
								Math.round(props.quarterLength / 4),
								1,
								Infinity,
							),
							keyboardShortcut: "t",
						},
						{
							minutes: helpers.bound(
								Math.round(props.quarterLength / 2),
								1,
								Infinity,
							),
							keyboardShortcut: "s",
						},
					];

		// Dedupe
		const skipMinutesValues = new Set();
		skipMinutes = skipMinutes.filter(({ minutes }) => {
			if (skipMinutesValues.has(minutes)) {
				return false;
			}

			skipMinutesValues.add(minutes);
			return true;
		});

		const menuItems: FastForward[] = skipMinutes.map(
			({ minutes, keyboardShortcut }) =>
				({
					label: `${minutes} ${helpers.plural("minute", minutes)}`,
					keyboardShortcut,
					onClick: () => {
						playSeconds(60 * minutes);
					},
				}) as FastForward,
		);

		// Baseball has no clock, except the shootout works the same as other sports
		if (__SPORT !== "baseball" || boxScore.current.shootout) {
			menuItems.push({
				label: `End of ${
					boxScore.current.elamTarget !== undefined
						? "game"
						: boxScore.current.shootout
							? "shootout"
							: boxScore.current.overtime
								? "period"
								: getPeriodName(boxScore.current.numPeriods)
				}`,
				keyboardShortcut: "q",
				onClick: () => {
					playSeconds(Infinity);
				},
			});
		}

		if (
			!boxScore.current.elam &&
			!boxScore.current.shootout &&
			__SPORT !== "baseball"
		) {
			menuItems.push({
				label: "Last 2 minutes",
				keyboardShortcut: "u",
				onClick: () => {
					playUntilLastTwoMinutes();
				},
			});
		}

		menuItems.push(...sportFastForwards);

		if (
			bySport({
				baseball: true,
				basketball: false,
				football: true,
				hockey: true,
			}) &&
			!boxScore.current.shootout
		) {
			menuItems.push({
				label: `Next ${bySport({
					hockey: "goal",
					default: "score",
				})}`,
				keyboardShortcut: "g",
				onClick: () => {
					playUntilNextScore();
				},
			});
		}

		if (
			boxScore.current.elam &&
			!boxScore.current.elamOvertime &&
			boxScore.current.elamTarget === undefined
		) {
			menuItems.push({
				label: "Elam Ending",
				keyboardShortcut: "u",
				onClick: () => {
					playUntilElamEnding();
				},
			});
		}

		return menuItems;
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [
		boxScore.current.elam,
		boxScore.current.elamTarget,
		boxScore.current.overtime,
		boxScore.current.shootout,
		numPeriodStarts,
		processToNextPause,
		props.quarterLength,
		started,
	]);

	const scrollTop = useRef<HTMLDivElement>(null);

	const [showWarning, setShowWarning] = useLocalStorageState(
		"showLiveSimWarning",
		{
			defaultValue: true,
		},
	);

	const [liveGameStickyDiv, setLiveGameStickyDiv] =
		useState<HTMLElement | null>(null);
	const isStuck = useIsStuck(liveGameStickyDiv);

	// Needs to return actual div, not fragment, for AutoAffix!!!
	return (
		<div>
			{confetti.display ? <Confetti colors={confetti.colors} /> : null}

			{showWarning ? (
				<p className="text-danger">
					{navigateWarning}
					<>
						{" "}
						<button
							className="btn btn-link p-0 border-0 align-baseline"
							onClick={() => {
								setShowWarning(false);
							}}
						>
							(Dismiss)
						</button>
					</>
				</p>
			) : null}

			<div className="row" ref={scrollTop}>
				<div className="col-md-9">
					{boxScore.current.gid >= 0 ? (
						<div className="live-game-sticky" ref={setLiveGameStickyDiv}>
							<div className="pt-1 pt-md-0 live-game-score-wrapper">
								<HeadlineScoreLive
									boxScore={boxScore.current}
									isStuck={isStuck}
								/>
								<div className="d-flex align-items-center d-md-none pt-2">
									<PlayPauseNext
										className="me-2"
										disabled={boxScore.current.gameOver}
										fastForwardAlignRight
										fastForwards={fastForwardMenuItems}
										onPlay={handlePlay}
										onPause={handlePause}
										onNext={handleNextPlay}
										paused={paused}
										titlePlay="Resume Simulation"
										titlePause="Pause Simulation"
										titleNext="Show Next Play"
										// Since we have two PlayPauseNexts rendered, ignore shortcuts on one
										ignoreKeyboardShortcuts
									/>
									<input
										type="range"
										className="form-range flex-grow-1"
										min="1"
										max="33"
										step="1"
										value={speed}
										onChange={handleSpeedChange}
										title="Speed"
									/>
								</div>
							</div>
							<div className="d-flex d-md-none">
								<div className="ms-auto btn-group">
									<button
										className="btn btn-light-bordered"
										onClick={() => {
											scrollTop.current?.scrollIntoView();
										}}
									>
										Top
									</button>
									{__SPORT !== "football"
										? teamsInDisplayOrder(
												boxScore.current.teams as [any, any],
											).map((t, i) => (
												<button
													key={i}
													className="btn btn-light-bordered"
													onClick={() => {
														document
															.getElementById(`scroll-team-${i + 1}`)
															?.scrollIntoView();
													}}
												>
													{t.abbrev}
												</button>
											))
										: null}
									<button
										className="btn btn-light-bordered"
										onClick={() => {
											playByPlayDiv.current?.scrollIntoView();
										}}
									>
										Plays
									</button>
								</div>
							</div>
						</div>
					) : null}
					{boxScore.current.gid >= 0 ? (
						// Not in live-game-sticky, because it would take up too much space when scrolled down. On large screens, there is already blank space above the line score next to the team logos, so it doesn't need any margin below.
						<div className="mt-3 mt-md-1 mb-3 mb-lg-0">
							<LiveWinProbability
								boxScore={boxScore.current}
								quarterLength={props.quarterLength}
								sportState={playback.current?.sportState}
							/>
						</div>
					) : null}
					{boxScore.current.gid >= 0 && !boxScore.current.exhibition ? (
						<WinProbabilityChart
							gameOver={!!boxScore.current.gameOver}
							samples={winpSamples.current}
							teams={boxScore.current.teams}
							xDomain={getLiveWinpXDomain({
								boxScore: boxScore.current,
								quarterLength: props.quarterLength,
								x: winpXState.current.x,
							})}
						/>
					) : null}
					{boxScore.current.gid >= 0 ? (
						<BoxScoreWrapper
							Row={PlayerRow}
							boxScore={boxScore.current}
							live
							playIndex={playIndex}
							sportState={playback.current?.sportState}
						/>
					) : (
						<h2>Loading...</h2>
					)}
				</div>
				<div className="col-md-3">
					<div className="live-game-affix">
						<div className="d-none d-md-flex align-items-center mb-3 pt-md-2">
							<PlayPauseNext
								className="me-2"
								disabled={boxScore.current.gameOver}
								fastForwardAlignRight
								fastForwards={fastForwardMenuItems}
								onPlay={handlePlay}
								onPause={handlePause}
								onNext={handleNextPlay}
								paused={paused}
								titlePlay="Resume Simulation"
								titlePause="Pause Simulation"
								titleNext="Show Next Play"
							/>
							<input
								type="range"
								className="form-range flex-grow-1"
								min="1"
								max="33"
								step="1"
								value={speed}
								onChange={handleSpeedChange}
								title="Speed"
							/>
						</div>
						<PlayByPlay
							boxScore={boxScore.current}
							entries={playByPlayEntries.current}
							playByPlayDivRef={playByPlayDiv}
						/>
					</div>
				</div>
			</div>
		</div>
	);
};

const LiveGameWrapper = (props: View<"liveGame">) => {
	useTitleBar({ title: "Live Game Simulation", hideNewWindow: true });

	return <LiveGame {...props} />;
};

export default LiveGameWrapper;
