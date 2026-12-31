import clsx from "clsx";
import {
	Component,
	type ChangeEvent,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	type CSSProperties,
	type ReactNode,
	memo,
	type MutableRefObject,
} from "react";
import { TeamLogoInline } from "../../components/TeamLogoInline.tsx";
import useTitleBar from "../../hooks/useTitleBar.tsx";
import { helpers } from "../../util/helpers.ts";
import { toWorker } from "../../util/toWorker.ts";
import type { View } from "../../../common/types.ts";
import { bySport, isSport } from "../../../common/sportFunctions.ts";
import useLocalStorageState from "use-local-storage-state";
import { processLiveGameEvents } from "../../util/processLiveGameEvents.ts";
import {
	initialPaceFromSchedule,
	nextPlayTick,
	paceFromSpan,
	playDelayMs,
	scheduleSpan,
} from "../../util/liveGamePace.ts";
import {
	BoxScoreWrapper,
	HeadlineScoreLive,
} from "../../components/BoxScoreWrapper.tsx";
import { useIsStuck } from "../../hooks/useIsStuck.ts";
import { router } from "../../router/index.ts";
import { realtimeUpdate } from "../../util/realtimeUpdate.ts";
import { localActions } from "../../util/local.ts";
import {
	clearSavedLiveGame,
	getLidFromPath,
	loadSavedLiveGame,
	saveLiveGame,
	type SavedLiveGame,
} from "../../util/liveGameSaved.ts";
import {
	PlayPauseNext,
	type FastForward,
} from "../../components/PlayPauseNext.tsx";
import { Confetti } from "./Confetti.tsx";
import Match2DComponent from "./Match2D.basketball.tsx";
import BroadcastBar from "./BroadcastBar.tsx";
import LiveStatsDrawer from "./LiveStatsDrawer.tsx";
import CoachingPanel from "./CoachingPanel.tsx";
import type {
	LiveDeltaPayload,
	LiveSessionInfo,
} from "../../../common/liveCoaching.ts";
import {
	normalizeTeamTactics,
	PLAY_PRESETS,
	type TeamTactics,
} from "../../../common/tactics.ts";
import { BoxScoreRow } from "../../components/BoxScoreRow.tsx";
import { getPeriodName } from "../../../common/getPeriodName.ts";
import { getNbaTeam } from "../../../common/nbaTeams.ts";

/**
 * Visionneuse 2D : basket uniquement (le moteur zengm2d n'existe que pour le
 * basket). `bySport` est remplace statiquement au build, donc les autres sports
 * n'embarquent ni le composant ni le moteur.
 */
const Match2D = bySport<typeof Match2DComponent | undefined>({
	basketball: Match2DComponent,
	default: undefined,
});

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

const getSeconds = (time: string | undefined) => {
	if (!time) {
		return 0;
	}

	const parts = time.split(":").map((x) => Number.parseInt(x));
	if (parts.length === 0) {
		return 0;
	}
	if (parts.length === 1) {
		// Seconds only being displayed
		return Number.parseFloat(time);
	}
	const [min, sec] = parts as [number, number];
	return min * 60 + sec;
};

const DEFAULT_SPORT_STATE: any = undefined;

type PlayByPlayEntryInfo = {
	key: number;
	score: ReactNode | undefined;
	/** Score au format domicile–exterieur (meme ordre que la scoreline). */
	homeAwayScore?: [number, number];
	scoreDiff: number;
	scoreType: string | undefined;
	outs: number | undefined;
	t: 0 | 1 | undefined;
	text: ReactNode;
	textOnly: boolean;
	time: string;
};

const cloneJson = <T,>(value: T): T =>
	value === undefined ? value : structuredClone(value);

/** Construit l'entree de play-by-play d'un arret, partage entre le direct et
 * la restauration d'une sauvegarde (memes entrees, meme rendu). */
const makePlayByPlayEntry = ({
	boxScore,
	output,
	scoreDiff,
	prevOuts,
	sportState,
	key,
}: {
	boxScore: any;
	output: ReturnType<typeof processLiveGameEvents>;
	scoreDiff: number;
	prevOuts: any;
	sportState: any;
	key: number;
}): PlayByPlayEntryInfo | undefined => {
	if (output.text === undefined) {
		return undefined;
	}
	const shootout = !!boxScore.shootout;
	const ptsKey = shootout ? "sPts" : "pts";

	let outs;
	if (isSport("baseball") && output.sportState.outs > prevOuts) {
		outs = output.sportState.outs;
	}

	// For baseball, always show logo of the batting team, since t is not always sent in output (or maybe never sent)
	const t = isSport("baseball") ? sportState.o : output.t;

	let score;
	let scoreType;
	if (scoreDiff !== 0) {
		// Swap team for safety
		const scoreT =
			isSport("football") && sportState.plays.at(-1)?.scoreInfo?.type === "SF"
				? t === 0
					? 1
					: 0
				: t;

		score =
			scoreT === 0 ? (
				<>
					<b>{boxScore.teams[0][ptsKey]}</b>-
					<span className="text-body-secondary">
						{boxScore.teams[1][ptsKey]}
					</span>
				</>
			) : scoreT === 1 ? (
				<>
					<span className="text-body-secondary">
						{boxScore.teams[0][ptsKey]}
					</span>
					-<b>{boxScore.teams[1][ptsKey]}</b>
				</>
			) : undefined;

		if (isSport("football")) {
			// If no score type, then it must be a penalty overturning a score
			scoreType =
				sportState.plays.at(-1)?.scoreInfo?.long ?? "Penalty overturned score";
		}
	}

	let time = "";
	// Baseball has no time, football it's displayed with down/distance before play. In both cases, skip showing time for individual entries.
	if (
		bySport({
			baseball: false,
			basketball: true,
			football: false,
			hockey: true,
		})
	) {
		if (shootout && t !== undefined) {
			time = `Attempt ${boxScore.teams[t].sAtt}`;
		} else if (isSport("basketball") && boxScore.elamTarget !== undefined) {
			time = `Target: ${boxScore.elamTarget}`;
		} else {
			time = boxScore.time;
		}
	}

	const homePts = boxScore.teams?.[1]?.[ptsKey] ?? 0;
	const awayPts = boxScore.teams?.[0]?.[ptsKey] ?? 0;

	return {
		key,
		score,
		homeAwayScore: scoreDiff !== 0 ? [homePts, awayPts] : undefined,
		scoreDiff,
		scoreType,
		outs,
		text: output.text,
		textOnly: output.textOnly,
		t,
		time,
	};
};

/** Reconstruit box score, play-by-play et etats annexes d'une sauvegarde en
 * rejouant les evenements deja consommes (deterministe, sans horloge ni
 * animation). */
const restoreLiveGameState = (
	initialBoxScore: any,
	originalEvents: any[],
	consumedEvents: number,
) => {
	const boxScore = cloneJson(initialBoxScore);
	const pending = originalEvents.slice(
		0,
		Math.max(0, Math.min(originalEvents.length, Math.floor(consumedEvents))),
	);
	const entries: PlayByPlayEntryInfo[] = [];
	let overtimes = 0;
	let quarters: string[] = [];
	let sportState: any =
		DEFAULT_SPORT_STATE !== undefined ? { ...DEFAULT_SPORT_STATE } : undefined;
	let possessionChange: boolean | undefined;

	let guard = 0;
	while (pending.length > 0 && guard++ < 200000) {
		const shootout = !!boxScore.shootout;
		const ptsKey = shootout ? "sPts" : "pts";
		const prevOuts = sportState?.outs;
		const prevPts = boxScore.teams[0][ptsKey] + boxScore.teams[1][ptsKey];

		const output = processLiveGameEvents({
			boxScore,
			events: pending,
			overtimes,
			quarters,
			sportState,
		});
		const currentPts = boxScore.teams[0][ptsKey] + boxScore.teams[1][ptsKey];
		const scoreDiff = currentPts - prevPts;

		overtimes = output.overtimes;
		quarters = output.quarters;
		possessionChange = output.possessionChange;
		sportState = output.sportState;

		const entry = makePlayByPlayEntry({
			boxScore,
			output,
			scoreDiff,
			prevOuts,
			sportState,
			key: entries.length,
		});
		if (entry) {
			entries.unshift(entry);
		}
	}

	return {
		boxScore,
		entries,
		overtimes,
		quarters,
		possessionChange,
		sportState,
	};
};

const PlayByPlayEntry = memo(
	({ boxScore, entry }: { boxScore: any; entry: PlayByPlayEntryInfo }) => {
		let scoreBlock = null;
		if (entry.score) {
			if (isSport("basketball")) {
				scoreBlock = entry.score;
			} else {
				scoreBlock = (
					<>
						<span
							className={`fw-bold ${
								entry.scoreDiff >= 0 &&
								(!isSport("football") || entry.scoreType !== "Safety")
									? "text-success"
									: "text-danger"
							}`}
						>
							{bySport({
								baseball: boxScore.shootout
									? "Home run!"
									: `${entry.scoreDiff} ${helpers.plural(
											"run scores",
											entry.scoreDiff,
											"runs score",
										)}!`,
								basketball: "",
								football: boxScore.shootout
									? "It's good!"
									: `${entry.scoreType ?? "???"}!`,
								hockey: "Goal!",
							})}
						</span>{" "}
						{entry.score}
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
							{isSport("basketball") ? scoreBlock : null}
						</div>
					) : null}
					{isSport("hockey") ? scoreBlock : null}
					{entry.text}
					{!isSport("basketball") && !isSport("hockey") ? (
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
	boxScore: any;
	entries: PlayByPlayEntryInfo[];
	playByPlayDivRef: MutableRefObject<HTMLDivElement | null>;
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
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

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

type ExitDialogState = {
	/** Navigation SPA en attente (retour navigateur, lien) : true = rester. */
	resolve?: (allow: boolean) => void;
	/** Bouton Quitter du module : navigation a lancer apres le choix. */
	after?: () => void;
};

type LiveGameProps = View<"liveGame"> & { resume?: SavedLiveGame };

export const LiveGame = (props: LiveGameProps) => {
	const resume = props.resume;
	const lid = getLidFromPath();

	// Copie intacte du payload initial : la lecture mute boxScore/events, mais
	// la sauvegarde a besoin de l'etat de depart pour reconstruire au reprise.
	const initialBoxScoreRef = useRef<any>(null);
	if (initialBoxScoreRef.current === null) {
		initialBoxScoreRef.current = cloneJson(props.initialBoxScore ?? {});
	}
	const initialEventsRef = useRef<any[]>([]);
	if (initialEventsRef.current.length === 0 && Array.isArray(props.events)) {
		initialEventsRef.current = props.events.slice();
	}
	const restoreRef = useRef<
		ReturnType<typeof restoreLiveGameState> | null | undefined
	>(undefined);
	if (restoreRef.current === undefined) {
		restoreRef.current = resume
			? restoreLiveGameState(
					props.initialBoxScore,
					props.events ?? [],
					resume.consumedEvents,
				)
			: null;
	}
	const restored = restoreRef.current;

	const [paused, setPaused] = useState(false);
	const [statsOpen, setStatsOpen] = useState(false);
	const [liveFrame, setLiveFrame] = useState<{
		score: [number, number];
		gameClock: number;
		period: number;
		shotClock: number;
		possession: number | null;
		players?: { pid: number; team: number; jersey: number; stamina: number }[];
	} | null>(null);
	const pausedRef = useRef(paused);
	const [speed, setSpeed] = useLocalStorageState("live-game-speed", {
		defaultValue: String(DEFAULT_SPEED),
	});
	const speedRef = useRef(Number.parseInt(speed));
	const [playIndex, setPlayIndex] = useState(resume?.playIndex ?? -1);
	// Horloge de la visionneuse 2D : le play-by-play est l'horloge de reference
	// (tick moteur) et fournit son rythme mesure (ticks par seconde murale), sans
	// lequel le rendu se fige a chaque arret (voir liveGamePace.ts).
	const initialResumePace = resume
		? (initialPaceFromSchedule(
				((props.events ?? []) as any[]).slice(resume.consumedEvents),
				speedToMs(speedRef.current || DEFAULT_SPEED),
			) ??
			resume.pace ??
			null)
		: null;
	const [match2dClock, setMatch2dClock] = useState<{
		tick: number;
		pace: number | null;
	}>({
		tick: resume?.tick ?? 0,
		pace: initialResumePace,
	});
	// Rythme constant du rendu 2D (ticks moteur par seconde murale), deduit du
	// calendrier du play-by-play : la duree murale d'un play est proportionnelle
	// a son temps de jeu (plus de modulation 0,45x-1,6x ni de rattrapage).
	const playRateRef = useRef<number | null>(initialResumePace);
	const spanTotalsRef = useRef<{ spanTicks: number; gaps: number }>({
		spanTicks: 0,
		gaps: 0,
	});
	const playTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	/** Tick moteur reellement affiche par la 2D (curseur du renderer). */
	const tickAccessorRef = useRef<(() => number) | null>(null);
	const [started, setStarted] = useState(false);
	const [confetti, setConfetti] = useState<{
		colors?: [string, string, string];
		display: boolean;
	}>({
		display: false,
	});

	const boxScore = useRef<any>(
		restored ? restored.boxScore : cloneJson(initialBoxScoreRef.current),
	);

	// Le composant est d'abord monte avec un payload vide : le worker envoie
	// `fromAction` (navigation) puis le vrai play-by-play dans un second
	// update. On capture donc le payload initial des qu'il est complet, sans
	// ecraser l'etat d'une reprise.
	const payloadReadyRef = useRef(false);
	const freshPayloadReady =
		!resume && Boolean(props.initialBoxScore && props.events);
	if (!payloadReadyRef.current && (resume || freshPayloadReady)) {
		payloadReadyRef.current = true;
		if (!resume) {
			initialBoxScoreRef.current = cloneJson(props.initialBoxScore ?? {});
			initialEventsRef.current = Array.isArray(props.events)
				? props.events.slice()
				: [];
			boxScore.current = cloneJson(initialBoxScoreRef.current);
		}
	}

	const overtimes = useRef(restored?.overtimes ?? 0);
	const playByPlayDiv = useRef<HTMLDivElement | null>(null);
	const quarters = useRef<string[]>(restored?.quarters ?? []);
	const possessionChange = useRef<boolean | undefined>(
		restored?.possessionChange,
	);
	const componentIsMounted = useRef(false);
	const events = useRef<any[] | undefined>(
		resume ? (props.events ?? []).slice(resume.consumedEvents) : undefined,
	);
	const sportState = useRef(
		restored?.sportState ??
			(DEFAULT_SPORT_STATE ? { ...DEFAULT_SPORT_STATE } : undefined),
	);

	const playByPlayEntries = useRef<PlayByPlayEntryInfo[]>(
		restored?.entries ?? [],
	);

	const playIndexRef = useRef(playIndex);
	playIndexRef.current = playIndex;
	const clockStateRef = useRef(match2dClock);
	clockStateRef.current = match2dClock;

	const [liveActive, setLiveActive] = useState(true);
	const liveActiveRef = useRef(liveActive);
	liveActiveRef.current = liveActive;
	const [exitDialog, setExitDialog] = useState<ExitDialogState | null>(null);
	const exitDialogRef = useRef<ExitDialogState | null>(exitDialog);
	exitDialogRef.current = exitDialog;
	const skipBlockOnceRef = useRef(false);
	const moduleUrlRef = useRef(
		window.location.pathname + window.location.search,
	);
	const [saveError, setSaveError] = useState<string | null>(null);
	const saveBusyRef = useRef(false);

	// --- Direct V2 : session autoritative + coaching (temps-morts, pauses) ---
	type V2PanelState = { mode: "timeout" | "quarter"; tick?: number };
	const [v2, setV2] = useState<{
		info: LiveSessionInfo;
		coaching: any[];
	} | null>(null);
	const v2Ref = useRef<{ info: LiveSessionInfo; coaching: any[] } | null>(v2);
	const v2ActiveRef = useRef(false);
	const v2GidRef = useRef<number | undefined>(undefined);
	const [v2Panel, setV2Panel] = useState<V2PanelState | null>(null);
	const v2PanelRef = useRef<V2PanelState | null>(v2Panel);
	v2PanelRef.current = v2Panel;
	const [v2Busy, setV2Busy] = useState(false);
	const v2BusyRef = useRef(false);
	const v2QuarterBreakRef = useRef(false);
	const v2FinishedRef = useRef(false);
	const [v2Error, setV2Error] = useState<string | null>(null);
	const receivedPlaysRef = useRef(0);
	const consumedPlaysRef = useRef(0);
	const v2On = v2 !== null;

	const applyV2Data = useCallback((info: LiveSessionInfo, coaching: any[]) => {
		v2Ref.current = { info, coaching };
		setV2({ info, coaching });
	}, []);

	const clearPlayTimer = useCallback(() => {
		if (playTimerRef.current !== null) {
			clearTimeout(playTimerRef.current);
			playTimerRef.current = null;
		}
	}, []);

	/** Rythme constant courant d'apres les ticks accumules et la vitesse choisie. */
	const currentPlayRate = useCallback((): number | null => {
		const totals = spanTotalsRef.current;
		return paceFromSpan(
			totals.spanTicks,
			totals.gaps,
			speedToMs(speedRef.current || DEFAULT_SPEED),
		);
	}, []);

	/** Enregistre le calendrier d'un segment (ou du match) et met a jour le rythme. */
	const registerSchedule = useCallback(
		(entries: readonly { tick?: number }[]): number | null => {
			const span = scheduleSpan(entries);
			const totals = spanTotalsRef.current;
			totals.spanTicks += span.spanTicks;
			totals.gaps += span.gaps;
			const rate = paceFromSpan(
				totals.spanTicks,
				totals.gaps,
				speedToMs(speedRef.current || DEFAULT_SPEED),
			);
			playRateRef.current = rate;
			return rate;
		},
		[],
	);

	const applyPlayRate = useCallback((): number | null => {
		const rate = currentPlayRate();
		playRateRef.current = rate;
		if (rate !== null) {
			setMatch2dClock((prev) =>
				prev.pace === rate ? prev : { ...prev, pace: rate },
			);
		}
		return rate;
	}, [currentPlayRate]);

	/** Planifie le prochain play en temps de jeu (voir scheduleNextPlay). */
	const scheduleNextPlayRef = useRef<() => void>(() => {});

	// Make sure to call setPlayIndex after calling this! Can't be done inside because React is not always smart enough to batch renders
	const processToNextPause = useCallback(
		(force?: boolean): number => {
			if (
				!componentIsMounted.current ||
				(pausedRef.current && !force) ||
				!events.current
			) {
				return 0;
			}

			const startSeconds = getSeconds(boxScore.current.time);

			const shootout = !!boxScore.current.shootout;
			const ptsKey = shootout ? "sPts" : "pts";

			// Save here since it is mutated in processLiveGameEvents
			const prevOuts = sportState.current?.outs;
			const prevPts =
				boxScore.current.teams[0][ptsKey] + boxScore.current.teams[1][ptsKey];

			const output = processLiveGameEvents({
				boxScore: boxScore.current,
				events: events.current,
				overtimes: overtimes.current,
				quarters: quarters.current,
				sportState: sportState.current,
			});
			const text = output.text;
			const currentPts =
				boxScore.current.teams[0][ptsKey] + boxScore.current.teams[1][ptsKey];
			const scoreDiff = currentPts - prevPts;

			overtimes.current = output.overtimes;
			quarters.current = output.quarters;
			possessionChange.current = output.possessionChange;
			sportState.current = output.sportState;
			if (output.tick !== undefined) {
				// Tick du play livre : le rendu 2D s'y cale (le rythme, lui, est
				// constant et vient du calendrier, pas des arrivees).
				const tick = output.tick;
				setMatch2dClock((prev) =>
					prev.tick === tick ? prev : { ...prev, tick },
				);
			}

			if (text !== undefined) {
				const entry = makePlayByPlayEntry({
					boxScore: boxScore.current,
					output,
					scoreDiff,
					prevOuts,
					sportState: sportState.current,
					key: playByPlayEntries.current.length,
				});
				if (entry) {
					playByPlayEntries.current.unshift(entry);
				}
			}

			if (events.current && events.current.length > 0) {
				if (!pausedRef.current) {
					scheduleNextPlayRef.current();
				}
			} else {
				const v2State = v2Ref.current;
				if (
					v2ActiveRef.current &&
					v2State &&
					v2State.info.status !== "finished"
				) {
					// Pause de fin de periode : le match n'est pas termine, on attend
					// les consignes du coach avant de simuler le quart-temps suivant.
					v2QuarterBreakRef.current = true;
					pausedRef.current = true;
					setPaused(true);
					setV2Panel((prev) => prev ?? { mode: "quarter" });
				} else {
					boxScore.current.time = "0:00";
					boxScore.current.gameOver = true;
					boxScore.current.possession = undefined;

					if (v2ActiveRef.current) {
						const tAway = boxScore.current.teams?.[0];
						const tHome = boxScore.current.teams?.[1];
						if (tHome && tAway) {
							const homeWins = (tHome.pts ?? 0) >= (tAway.pts ?? 0);
							const w = homeWins ? tHome : tAway;
							const l = homeWins ? tAway : tHome;
							boxScore.current.won = { tid: w.tid, pts: w.pts, sPts: w.sPts };
							boxScore.current.lost = { tid: l.tid, pts: l.pts, sPts: l.sPts };
						}
						boxScore.current.overtimes = Math.max(
							0,
							(v2State?.info.completedPeriod ?? 0) -
								(boxScore.current.numPeriods ?? 4),
						);
						v2FinishedRef.current = true;
					}

					// Update team records with result of game
					// Keep in sync with liveGame.ts
					if (!boxScore.current.exhibition) {
						const confettiFlag = v2ActiveRef.current
							? Boolean(v2State?.info.confetti)
							: props.confetti;
						for (const t of boxScore.current.teams) {
							if (boxScore.current.playoffs) {
								if (t.playoffs) {
									if (boxScore.current.won.tid === t.tid) {
										t.playoffs.won += 1;

										if (confettiFlag) {
											setConfetti({
												display: true,
												colors: t.colors,
											});
										}
									} else if (boxScore.current.lost.tid === t.tid) {
										t.playoffs.lost += 1;
									}
								}
							} else {
								if (
									boxScore.current.won.pts === boxScore.current.lost.pts &&
									boxScore.current.won.sPts === boxScore.current.lost.sPts
								) {
									// Tied!
									if (t.tied !== undefined) {
										t.tied += 1;
									}
								} else if (boxScore.current.won.tid === t.tid) {
									t.won += 1;
								} else if (boxScore.current.lost.tid === t.tid) {
									if (boxScore.current.overtimes > 0 && props.otl) {
										t.otl += 1;
									} else {
										t.lost += 1;
									}
								}
							}
						}
					}

					if (!boxScore.current.exhibition) {
						setLiveActive(false);
					}
					clearSavedLiveGame(lid);
					onLiveSimOver();
				}
			}

			const endSeconds = getSeconds(boxScore.current.time);

			// This is negative when rolling over to a new quarter
			const elapsedSeconds = startSeconds - endSeconds;
			return elapsedSeconds;
		},
		[props.confetti, props.otl, lid],
	);

	/**
	 * Planifie le prochain play en TEMPS DE JEU : le delai mural vaut
	 * `(tick du prochain play - tick affiche) / rythme`. Le curseur 2D arrive
	 * donc sur le tick du play quand le minuteur echoue, a vitesse constante.
	 * Les arrets irreguliers du moteur (0,5 s a 22 s de jeu) ne font plus
	 * varier la vitesse de lecture : seul le rythme moyen du calendrier compte.
	 */
	const scheduleNextPlay = useCallback(() => {
		clearPlayTimer();
		if (pausedRef.current) {
			return;
		}
		const queue = events.current;
		if (!queue || queue.length === 0) {
			return;
		}
		const liveCursor = tickAccessorRef.current?.();
		const cursorTick =
			typeof liveCursor === "number" && Number.isFinite(liveCursor)
				? liveCursor
				: clockStateRef.current.tick;
		const delay = playDelayMs({
			nextTick: nextPlayTick(queue),
			cursorTick,
			pace: playRateRef.current,
			fallbackMs: speedToMs(speedRef.current || DEFAULT_SPEED),
		});
		playTimerRef.current = setTimeout(() => {
			playTimerRef.current = null;
			processToNextPause();
			setPlayIndex((prev) => prev + 1);
		}, delay);
	}, [clearPlayTimer, processToNextPause]);
	scheduleNextPlayRef.current = scheduleNextPlay;

	const buildSavedSnapshot = useCallback(
		(override?: {
			events: any[];
			zengm2d?: any;
			consumedEvents: number;
		}): SavedLiveGame | null => {
			const sourceEvents = override?.events ?? initialEventsRef.current;
			if (!Array.isArray(sourceEvents) || sourceEvents.length === 0) {
				return null;
			}
			const remaining = events.current;
			const consumed =
				override?.consumedEvents ??
				(remaining
					? Math.max(
							0,
							Math.min(
								sourceEvents.length,
								sourceEvents.length - remaining.length,
							),
						)
					: 0);
			const bs = boxScore.current;
			const t0 = bs.teams?.[0];
			const t1 = bs.teams?.[1];
			const score = `${t0?.abbrev ?? "?"} ${t0?.pts ?? 0} – ${t1?.abbrev ?? "?"} ${t1?.pts ?? 0}`;
			const clock = [bs.quarterShort, bs.time].filter(Boolean).join(" ");
			return {
				version: 1,
				savedAt: Date.now(),
				lid,
				gid: bs.gid,
				summary: clock ? `${score} · ${clock}` : score,
				payload: {
					initialBoxScore: cloneJson(initialBoxScoreRef.current),
					events: sourceEvents.slice(),
					zengm2d: override?.zengm2d ?? props.zengm2d,
					confetti: props.confetti,
					otl: props.otl,
					quarterLength: props.quarterLength,
				},
				consumedEvents: consumed,
				playIndex: playIndexRef.current,
				tick: clockStateRef.current.tick,
				pace: clockStateRef.current.pace,
			};
		},
		[lid, props.zengm2d, props.confetti, props.otl, props.quarterLength],
	);

	const closeExitDialog = useCallback((allowNavigation: boolean) => {
		const dialog = exitDialogRef.current;
		exitDialogRef.current = null;
		setExitDialog(null);
		setSaveError(null);
		if (allowNavigation) {
			// Un retour navigateur a deja change l'URL avant l'appel au blocker :
			// si on reste, on remet l'URL du module pour rester coherent.
			if (
				window.location.pathname + window.location.search !==
				moduleUrlRef.current
			) {
				window.history.pushState(
					{ path: moduleUrlRef.current },
					document.title,
					moduleUrlRef.current,
				);
			}
			dialog?.resolve?.(true);
			return;
		}
		setLiveActive(false);
		if (dialog?.resolve) {
			dialog.resolve(false);
		} else {
			dialog?.after?.();
		}
	}, []);

	const handleExitAutoSim = useCallback(() => {
		// Le resultat final est deja enregistre cote ligue par le worker : on
		// abandonne la lecture sans rejouer la fin et on efface une eventuelle
		// sauvegarde precedente.
		clearSavedLiveGame(lid);
		if (v2ActiveRef.current) {
			// Direct V2 : rien n'est ecrit avant le coup de sifflet final ;
			// abandonner libere la session, le match reste au calendrier.
			const gid = v2GidRef.current;
			if (gid !== undefined) {
				void toWorker("actions", "liveAbandon", { gid });
			}
			v2ActiveRef.current = false;
		}
		closeExitDialog(false);
	}, [closeExitDialog, lid]);

	const handleExitSave = useCallback(async () => {
		if (saveBusyRef.current) {
			return;
		}
		saveBusyRef.current = true;
		const wasPaused = pausedRef.current;
		let override:
			| { events: any[]; zengm2d?: any; consumedEvents: number }
			| undefined;
		try {
			if (v2ActiveRef.current) {
				const gid = v2GidRef.current;
				if (gid === undefined) {
					throw new Error("Session live introuvable.");
				}
				// Direct V2 : le match n'est pas encore simule jusqu'au bout. On
				// termine les quarts restants (tactiques courantes), on ecrit le
				// resultat officiel et on recupere le play-by-play complet + le
				// descripteur (timeline de coaching incluse) pour la sauvegarde.
				const consumed = Math.max(
					0,
					receivedPlaysRef.current - (events.current?.length ?? 0),
				);
				setPaused(true);
				pausedRef.current = true;
				const finished = (await toWorker("actions", "liveFinishSave", {
					gid,
				})) as { events: any[]; zengm2d: any; confetti?: boolean };
				override = {
					events: finished.events,
					zengm2d: finished.zengm2d,
					consumedEvents: consumed,
				};
			}
			const snapshot = buildSavedSnapshot(override);
			if (!snapshot) {
				throw new Error("Impossible de construire la sauvegarde.");
			}
			if (!saveLiveGame(lid, snapshot)) {
				throw new Error(
					"Stockage local saturé : sauvegarde impossible. Terminez ou continuez le match.",
				);
			}
			if (v2ActiveRef.current) {
				v2ActiveRef.current = false;
				v2FinishedRef.current = true;
			}
			closeExitDialog(false);
		} catch (error) {
			if (!wasPaused) {
				setPaused(false);
				pausedRef.current = false;
			}
			setSaveError(`Sauvegarde impossible : ${(error as Error).message}`);
		} finally {
			saveBusyRef.current = false;
		}
	}, [buildSavedSnapshot, closeExitDialog, lid]);

	const requestExit = useCallback(() => {
		const scheduleUrl = lid > 0 ? `/l/${lid}/daily_schedule` : "/";
		if (!liveActiveRef.current || boxScore.current.gameOver) {
			skipBlockOnceRef.current = true;
			void realtimeUpdate([], scheduleUrl);
			return;
		}
		setSaveError(null);
		setExitDialog({
			after: () => {
				skipBlockOnceRef.current = true;
				void realtimeUpdate([], scheduleUrl);
			},
		});
	}, [lid]);

	useEffect(() => {
		if (!liveActive) {
			return;
		}
		const blocker = (refresh: boolean): boolean | Promise<boolean> => {
			if (refresh || skipBlockOnceRef.current) {
				skipBlockOnceRef.current = false;
				return false;
			}
			// Une confirmation est deja ouverte : on bloque les navigations
			// concurrentes sans empiler un second dialogue.
			if (exitDialogRef.current) {
				return true;
			}
			return new Promise<boolean>((resolve) => {
				setSaveError(null);
				const dialog: ExitDialogState = { resolve };
				exitDialogRef.current = dialog;
				setExitDialog(dialog);
			});
		};
		router.shouldBlock = blocker;
		return () => {
			if (router.shouldBlock === blocker) {
				router.shouldBlock = undefined;
			}
		};
	}, [liveActive]);

	useEffect(() => {
		componentIsMounted.current = true;

		return () => {
			componentIsMounted.current = false;
			if (playTimerRef.current !== null) {
				clearTimeout(playTimerRef.current);
				playTimerRef.current = null;
			}
			if (v2ActiveRef.current && !v2FinishedRef.current) {
				const gid = v2GidRef.current;
				if (gid !== undefined) {
					void toWorker("actions", "liveAbandon", { gid });
				}
			}
			onLiveSimOver();
		};
	}, []);

	const startLiveGame = useCallback(
		(events2: any[]) => {
			events.current = events2;
			receivedPlaysRef.current = events2.length;
			consumedPlaysRef.current = 0;
			// Rythme constant deduit du calendrier du segment : duree murale d'un
			// play proportionnelle a son temps de jeu, des la premiere image.
			spanTotalsRef.current = { spanTicks: 0, gaps: 0 };
			const pace = registerSchedule(events2);
			setMatch2dClock({ tick: 0, pace });
			scheduleNextPlay();
		},
		[registerSchedule, scheduleNextPlay],
	);

	useEffect(() => {
		if (started || !(resume || props.events)) {
			return;
		}
		setStarted(true);
		if (resume) {
			// Reprise : boxScore/events/entrees sont deja restaures. On signale
			// seulement la lecture active et on relance la boucle (le calendrier
			// restant a deja fourni le rythme via initialResumePace).
			spanTotalsRef.current = { spanTicks: 0, gaps: 0 };
			const resumedRate = registerSchedule(events.current ?? []);
			if (resumedRate === null) {
				playRateRef.current = initialResumePace;
			}
			scheduleNextPlay();
			localActions.update({ liveGameInProgress: true });
		} else {
			clearSavedLiveGame(lid);
			initialBoxScoreRef.current = cloneJson(props.initialBoxScore ?? {});
			initialEventsRef.current = Array.isArray(props.events)
				? props.events.slice()
				: [];
			boxScore.current = cloneJson(initialBoxScoreRef.current);
			const liveV2 = (props as any).liveV2 as
				| { info: LiveSessionInfo; coaching?: any[] }
				| undefined;
			if (liveV2?.info) {
				v2ActiveRef.current = true;
				v2GidRef.current = liveV2.info.gid;
				v2QuarterBreakRef.current = false;
				v2FinishedRef.current = false;
				applyV2Data(liveV2.info, liveV2.coaching ?? []);
				receivedPlaysRef.current = Array.isArray(props.events)
					? props.events.length
					: 0;
				consumedPlaysRef.current = 0;
			}
			startLiveGame(props.events.slice());
		}
	}, [
		props.events,
		props.initialBoxScore,
		resume,
		started,
		startLiveGame,
		lid,
		processToNextPause,
		applyV2Data,
		registerSchedule,
		scheduleNextPlay,
		initialResumePace,
		props,
	]);

	const handleSpeedChange = (event: ChangeEvent<HTMLInputElement>) => {
		const speed = event.target.value;
		setSpeed(speed);
		speedRef.current = Number.parseInt(speed);
		// Nouveau rythme : meme calendrier, autre duree murale par play. Le
		// minuteur en attente est recalcule avec le nouveau rythme.
		const rate = currentPlayRate();
		playRateRef.current = rate;
		if (rate !== null) {
			setMatch2dClock((prev) =>
				prev.pace === rate ? prev : { ...prev, pace: rate },
			);
		}
		if (!pausedRef.current) {
			scheduleNextPlay();
		}
	};

	const handlePause = useCallback(() => {
		setPaused(true);
		pausedRef.current = true;
		clearPlayTimer();
	}, [clearPlayTimer]);

	/** Applique le delta renvoye par la session V2 : remplace la file de plays
	 * restante a partir du point consomme et met a jour l'etat de session. */
	const applyV2Payload = useCallback(
		(payload: LiveDeltaPayload, consumed: number) => {
			const delta = payload.events ?? [];
			events.current = delta.slice();
			receivedPlaysRef.current = consumed + delta.length;
			consumedPlaysRef.current = consumed;
			applyV2Data(payload.info, payload.coaching ?? []);
			const bs = boxScore.current;
			if (bs?.teams) {
				// Cote moteur 0 (domicile) = equipe indice 1 de la box score live
				// (order inversee : domicile en bas), cote moteur 1 = indice 0.
				const map = [1, 0] as const;
				for (const side of [0, 1] as const) {
					const t = bs.teams[map[side]];
					if (t) {
						t.timeouts = payload.info.timeoutsLeft[side];
					}
				}
			}
		},
		[applyV2Data],
	);

	const handleTimeout = useCallback(async () => {
		const state = v2Ref.current;
		const gid = v2GidRef.current;
		if (
			!state ||
			gid === undefined ||
			v2BusyRef.current ||
			v2PanelRef.current ||
			boxScore.current.gameOver ||
			state.info.status === "finished" ||
			(state.info.timeoutsLeft[state.info.userSide] ?? 0) <= 0
		) {
			return;
		}
		v2BusyRef.current = true;
		setV2Busy(true);
		setV2Error(null);
		setPaused(true);
		pausedRef.current = true;
		clearPlayTimer();
		// Position logique = tick reellement affiche par la 2D (le moteur local
		// a simule jusqu'au curseur, pas seulement jusqu'au dernier play texte).
		// Le temps-mort s'applique donc la ou le spectateur voit le match : pas
		// de rembobinage ni de rejeu des secondes deja montrees.
		const consumed = receivedPlaysRef.current - (events.current?.length ?? 0);
		const liveCursor = tickAccessorRef.current?.();
		const tick =
			typeof liveCursor === "number" && Number.isFinite(liveCursor)
				? Math.ceil(liveCursor)
				: clockStateRef.current.tick;
		try {
			const payload = (await toWorker("actions", "liveTimeout", {
				gid,
				team: state.info.userSide,
				tick,
				consumedPlays: consumed,
			})) as LiveDeltaPayload;
			applyV2Payload(payload, consumed);
			setV2Panel({ mode: "timeout", tick });
		} catch (error) {
			setV2Error(`Temps-mort impossible : ${(error as Error).message}`);
		} finally {
			v2BusyRef.current = false;
			setV2Busy(false);
		}
	}, [applyV2Payload, clearPlayTimer]);

	const handleV2Resume = useCallback(
		async (tactics: TeamTactics) => {
			const state = v2Ref.current;
			const gid = v2GidRef.current;
			const panel = v2PanelRef.current;
			if (!state || gid === undefined || !panel || v2BusyRef.current) {
				return;
			}
			v2BusyRef.current = true;
			setV2Busy(true);
			setV2Error(null);
			const side = state.info.userSide;
			const sideKey = side === 0 ? "home" : "away";
			const original = state.info.tactics[sideKey];
			const changed = JSON.stringify(tactics) !== JSON.stringify(original);
			const consumed = receivedPlaysRef.current - (events.current?.length ?? 0);
			consumedPlaysRef.current = consumed;
			try {
				if (panel.mode === "quarter") {
					const payload = (await toWorker("actions", "liveNext", {
						gid,
						consumedPlays: consumed,
						...(changed ? { tactics: { [sideKey]: tactics } } : {}),
					})) as LiveDeltaPayload;
					v2QuarterBreakRef.current = false;
					applyV2Payload(payload, consumed);
					// Nouveau quart-temps : son calendrier rejoint les ticks accumules
					// et le rythme constant est mis a jour avant de reprendre.
					registerSchedule(payload.events ?? []);
					applyPlayRate();
					setV2Panel(null);
					setPaused(false);
					pausedRef.current = false;
					scheduleNextPlay();
				} else {
					if (changed) {
						const payload = (await toWorker("actions", "liveTactics", {
							gid,
							team: side,
							tactics,
							tick: panel.tick ?? clockStateRef.current.tick,
							consumedPlays: consumed,
						})) as LiveDeltaPayload;
						applyV2Payload(payload, consumed);
					}
					setV2Panel(null);
					setPaused(false);
					pausedRef.current = false;
					// Le premier play du delta (temps-mort) est au tick du curseur :
					// le minuteur le joue a son echeance.
					scheduleNextPlay();
				}
			} catch (error) {
				setV2Error(`Action impossible : ${(error as Error).message}`);
			} finally {
				v2BusyRef.current = false;
				setV2Busy(false);
			}
		},
		[applyV2Payload, applyPlayRate, registerSchedule, scheduleNextPlay],
	);

	const handlePlay = useCallback(() => {
		if (v2PanelRef.current) {
			return;
		}
		setPaused(false);

		// Without pausedRef check, this was a race condition and could lead to incorrect post-game records (counting as 2 or more wins)
		if (pausedRef.current) {
			pausedRef.current = false;
			// Reprise : le prochain play reste planifie en temps de jeu a partir
			// du curseur fige (le minuteur recalcule le temps restant).
			scheduleNextPlay();
		}

		setPlayIndex((prev) => prev + 1);
	}, [scheduleNextPlay, setPlayIndex]);

	const handleNextPlay = useCallback(() => {
		if (v2PanelRef.current) {
			return;
		}
		processToNextPause(true);
		setPlayIndex((prev) => prev + 1);
	}, [processToNextPause, setPlayIndex]);

	/** Simule la fin de la rencontre (le match est deja lance : pas de sortie). */
	const simulateToEnd = useCallback(() => {
		if (boxScore.current.gameOver || v2PanelRef.current) {
			return;
		}
		setPaused(true);
		pausedRef.current = true;
		let numPlays = 0;
		while (
			!boxScore.current.gameOver &&
			!(v2ActiveRef.current && v2QuarterBreakRef.current) &&
			numPlays < 200000
		) {
			processToNextPause(true);
			numPlays += 1;
		}
		setPlayIndex((prev) => prev + numPlays);
		// Le rendu 2D doit rattraper le tick final : on relance la lecture (le
		// match est termine, les controles restent desactives). Une pause de
		// coaching reste en pause : le panneau prend la main.
		if (!v2QuarterBreakRef.current && !v2PanelRef.current) {
			pausedRef.current = false;
			setPaused(false);
		}
	}, [processToNextPause, setPlayIndex]);

	const fastForwardMenuItems = useMemo(() => {
		if (v2ActiveRef.current) {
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
			// quarters.current.length can be 0 early in the game
			const initialQuarter = Math.max(1, quarters.current.length);

			const quartersToPlay =
				initialQuarter >= boxScore.current.numPeriods
					? 0
					: boxScore.current.numPeriods - initialQuarter;
			for (let i = 0; i < quartersToPlay; i++) {
				playSeconds(Infinity);
			}

			const currentSeconds = getSeconds(boxScore.current.time);
			const targetSeconds = 125; // 2 minutes plus 5 seconds, cause can't always be exact
			const secoundsToPlay = currentSeconds - targetSeconds;
			if (secoundsToPlay > 0) {
				playSeconds(secoundsToPlay);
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

		const playUntilChangeOfPossession = () => {
			let numPlays = 0;

			// If currently on one, play through it
			if (possessionChange.current) {
				while (possessionChange.current && !boxScore.current.gameOver) {
					processToNextPause(true);
					numPlays += 1;
				}
			}

			// Find next one
			while (!possessionChange.current && !boxScore.current.gameOver) {
				processToNextPause(true);
				numPlays += 1;
			}

			setPlayIndex((prev) => prev + numPlays);
		};

		// elamTarget check is because clock is set to Infinity in Elam ending, so we can't skip ahead minutes
		let skipMinutes =
			isSport("baseball") ||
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

		const getNumSidesSoFar = () =>
			boxScore.current.teams === undefined
				? 0
				: boxScore.current.teams[0].ptsQtrs.length +
					boxScore.current.teams[1].ptsQtrs.length;

		const menuItems: FastForward[] = [
			...skipMinutes.map(
				({ minutes, keyboardShortcut }) =>
					({
						label: `${minutes} ${helpers.plural("minute", minutes)}`,
						keyboardShortcut,
						onClick: () => {
							playSeconds(60 * minutes);
						},
					}) as FastForward,
			),
			...(isSport("baseball")
				? !boxScore.current.shootout
					? ([
							{
								label: "Next batter",
								keyboardShortcut: "o",
								onClick: () => {
									let numPlays = 0;

									const initialBatter = sportState.current?.batterPid;
									while (!boxScore.current.gameOver) {
										processToNextPause(true);
										numPlays += 1;

										const currentBatter = sportState.current?.batterPid;
										if (
											currentBatter !== undefined &&
											currentBatter >= 0 &&
											initialBatter !== currentBatter
										) {
											break;
										}
									}

									setPlayIndex((prev) => prev + numPlays);
								},
							},
							{
								label: "Next baserunner",
								keyboardShortcut: "t",
								onClick: () => {
									const sportStateBaseball = sportState.current as any;
									const initialBases = sportStateBaseball.bases ?? [];
									const initialBaserunners = new Set(
										initialBases.filter((pid: any) => pid !== undefined),
									);

									const initialHR =
										boxScore.current.teams[0].hr + boxScore.current.teams[1].hr;

									let numPlays = 0;

									while (!boxScore.current.gameOver) {
										processToNextPause(true);
										numPlays += 1;

										// Any new baserunner -> stop
										const baserunners = (sportStateBaseball.bases ?? []).filter(
											(pid: any) => pid !== undefined,
										);
										if (baserunners.length === 0) {
											// Handle case where it's a new inning and the same guy gets on base
											initialBaserunners.clear();
										}
										if (
											baserunners.some(
												(pid: any) => !initialBaserunners.has(pid),
											)
										) {
											break;
										}

										// Home run counts as new baserunner
										const currentHR =
											boxScore.current.teams[0].hr +
											boxScore.current.teams[1].hr;
										if (initialHR !== currentHR) {
											break;
										}
									}

									setPlayIndex((prev) => prev + numPlays);
								},
							},
							{
								label: "Side is retired",
								keyboardShortcut: "c",
								onClick: () => {
									let numPlays = 0;

									const numSidesSoFar = getNumSidesSoFar();
									while (
										!boxScore.current.gameOver &&
										!boxScore.current.shootout
									) {
										processToNextPause(true);
										numPlays += 1;

										if (numSidesSoFar !== getNumSidesSoFar()) {
											break;
										}
									}

									setPlayIndex((prev) => prev + numPlays);
								},
							},
							{
								label: "End of inning",
								keyboardShortcut: "q",
								onClick: () => {
									let numPlays = 0;

									const numSidesSoFar = getNumSidesSoFar();
									while (
										!boxScore.current.gameOver &&
										!boxScore.current.shootout
									) {
										processToNextPause(true);
										numPlays += 1;

										const newNum = getNumSidesSoFar();
										if (numSidesSoFar !== newNum && newNum % 2 === 1) {
											break;
										}
									}

									setPlayIndex((prev) => prev + numPlays);
								},
							},
							...(getNumSidesSoFar() <= (boxScore.current.numPeriods - 1) * 2
								? [
										{
											label: `${helpers.ordinal(boxScore.current.numPeriods)} inning`,
											keyboardShortcut: "u",
											onClick: () => {
												let numPlays = 0;

												while (
													getNumSidesSoFar() <=
														(boxScore.current.numPeriods - 1) * 2 &&
													!boxScore.current.gameOver
												) {
													processToNextPause(true);
													numPlays += 1;
												}

												setPlayIndex((prev) => prev + numPlays);
											},
										},
									]
								: []),
						] as FastForward[])
					: ([
							{
								label: "End of shootout",
								keyboardShortcut: "q",
								onClick: () => {
									playSeconds(Infinity);
								},
							},
						] as FastForward[])
				: ([
						{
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
						},
					] as FastForward[])),
		];

		if (
			!boxScore.current.elam &&
			!boxScore.current.shootout &&
			!isSport("baseball")
		) {
			menuItems.push({
				label: "Last 2 minutes",
				keyboardShortcut: "u",
				onClick: () => {
					playUntilLastTwoMinutes();
				},
			});
		}

		if (
			bySport({
				baseball: false,
				basketball: false,
				football: true,
				hockey: false,
			}) &&
			!boxScore.current.shootout
		) {
			menuItems.push({
				label: "Change of possession",
				keyboardShortcut: "c",
				onClick: () => {
					playUntilChangeOfPossession();
				},
			});
		}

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
		quarters.current.length,
		processToNextPause,
		v2On,
	]);

	const scrollTop = useRef<HTMLDivElement>(null);

	const [liveGameStickyDiv, setLiveGameStickyDiv] =
		useState<HTMLElement | null>(null);
	const isStuck = useIsStuck(liveGameStickyDiv);

	// Descripteur de rejeu 2D : present uniquement si ce match a ete simule par
	// le moteur zengm2d dans le worker (sinon la visionneuse n'est pas affichee).
	const zengm2dDescriptor: any = (props as any).zengm2d;
	const match2dTeams = zengm2dDescriptor
		? {
				home: boxScore.current.teams?.find(
					(t: any) => t.tid === zengm2dDescriptor.home?.tid,
				),
				away: boxScore.current.teams?.find(
					(t: any) => t.tid === zengm2dDescriptor.away?.tid,
				),
			}
		: undefined;
	// Parquet officiel NBA 2026-27 : uniquement quand l'equipe a domicile est
	// une vraie equipe NBA (les ligues fictives gardent le parquet derive).
	const homeNbaTeam = getNbaTeam(match2dTeams?.home);

	const show2D = Boolean(Match2D && zengm2dDescriptor);

	const fullTeamName = (
		side: "home" | "away",
		fallbackIndex: number,
	): string => {
		const team = match2dTeams?.[side];
		if (team?.region && team?.name) {
			return `${team.region} ${team.name}`;
		}
		const fromDescriptor = zengm2dDescriptor?.[side];
		if (fromDescriptor?.name) {
			return fromDescriptor.name;
		}
		return (
			team?.abbrev ?? boxScore.current.teams?.[fallbackIndex]?.abbrev ?? ""
		);
	};
	const topbarHome = fullTeamName("home", 0);
	const topbarAway = fullTeamName("away", 1);
	const topbarTitle =
		topbarHome && topbarAway
			? `${topbarHome} vs ${topbarAway}`
			: "Match en direct";
	const exitHomeTeam = match2dTeams?.home ?? boxScore.current.teams?.[0];
	const exitAwayTeam = match2dTeams?.away ?? boxScore.current.teams?.[1];
	const exitSummary = boxScore.current.teams
		? `${exitHomeTeam?.abbrev ?? "?"} ${exitHomeTeam?.pts ?? 0} – ${exitAwayTeam?.pts ?? 0} ${exitAwayTeam?.abbrev ?? "?"} · ${boxScore.current.quarterShort ?? ""} ${boxScore.current.time ?? ""}`
		: "";

	// --- Direct V2 : panneau de coaching et boutons dedies ---
	const v2SideKey = v2 ? (v2.info.userSide === 0 ? "home" : "away") : "home";
	const v2Tactics = v2
		? normalizeTeamTactics(v2.info.tactics[v2SideKey])
		: undefined;
	const v2Remaining = v2 ? (v2.info.timeoutsLeft[v2.info.userSide] ?? 0) : 0;
	const v2NumPeriods = boxScore.current.numPeriods ?? 4;
	const v2Completed = v2?.info.completedPeriod ?? 0;
	const v2PeriodTitle =
		v2Completed <= v2NumPeriods
			? `Fin du ${v2Completed === 1 ? "1er" : `${v2Completed}e`} ${
					v2NumPeriods === 4 ? "quart-temps" : "période"
				}`
			: v2Completed - v2NumPeriods === 1
				? "Fin de la prolongation"
				: `Fin de la ${v2Completed - v2NumPeriods}e prolongation`;

	const boxScoreNode =
		boxScore.current.gid >= 0 ? (
			<BoxScoreWrapper
				Row={PlayerRow}
				boxScore={boxScore.current}
				live
				playIndex={playIndex}
				sportState={sportState.current}
			/>
		) : (
			<h2>Loading...</h2>
		);
	const playByPlayNode = (
		<PlayByPlay
			boxScore={boxScore.current}
			entries={playByPlayEntries.current}
			playByPlayDivRef={playByPlayDiv}
		/>
	);

	// Ambiance autour du court : teinte des deux equipes (pas de bandes noires).
	const moduleStyle =
		show2D &&
		(match2dTeams?.home?.colors?.[0] || match2dTeams?.away?.colors?.[0])
			? {
					background: `radial-gradient(1100px 620px at 12% 0%, ${
						match2dTeams?.home?.colors?.[0] ?? "#ffb020"
					}26, transparent 62%), radial-gradient(1100px 620px at 88% 100%, ${
						match2dTeams?.away?.colors?.[0] ?? "#ffb020"
					}22, transparent 62%), #07090c`,
				}
			: undefined;

	// --- Direction B « Le Banc » sombre : donnees derivees pour le bandeau ---
	const lbHome = match2dTeams?.home;
	const lbAway = match2dTeams?.away;
	const lbHomeColor = lbHome?.colors?.[0] ?? "#0b6a42";
	const lbAwayColor = lbAway?.colors?.[0] ?? "#1b5e9e";
	const lbHomeLogo = lbHome?.imgURLSmall ?? lbHome?.imgURL;
	const lbAwayLogo = lbAway?.imgURLSmall ?? lbAway?.imgURL;
	const lbNum = (value: unknown): number => {
		const n = typeof value === "number" ? value : Number(value);
		return Number.isFinite(n) ? n : 0;
	};
	const lbScoreHome = lbNum(lbHome?.pts);
	const lbScoreAway = lbNum(lbAway?.pts);
	const lbParseClock = (value: unknown): number => {
		if (typeof value !== "string") {
			return 0;
		}
		const [m, sec] = value.split(":");
		return (Number(m) || 0) * 60 + (Number(sec) || 0);
	};
	const lbFormatClock = (seconds: number): string => {
		const safe = Math.max(0, Math.floor(seconds));
		const m = Math.floor(safe / 60);
		const sec = safe % 60;
		return `${m}:${String(sec).padStart(2, "0")}`;
	};
	const lbNumPeriods = Math.max(1, lbNum(boxScore.current.numPeriods) || 4);
	const lbLivePeriod = Math.max(1, liveFrame?.period ?? 1);
	const lbBoxQuarterShort =
		typeof boxScore.current.quarterShort === "string" &&
		boxScore.current.quarterShort
			? boxScore.current.quarterShort
			: "";
	const lbQuarterToPeriod = (label: string): number => {
		const quarterMatch = /^Q(\d+)$/i.exec(label);
		if (quarterMatch) {
			return Math.max(1, Number(quarterMatch[1]));
		}
		const otMatch = /^(\d*)OT$/i.exec(label);
		if (otMatch) {
			return lbNumPeriods + Math.max(1, Number(otMatch[1] || 1));
		}
		return 1;
	};
	// Source unique de verite : la box score / le play-by-play (meme reference
	// que le fil du match, la comparaison et le tiroir stats). Le rendu 2D Pixi
	// peut avoir quelques secondes de retard visuel, mais la scoreline ne doit
	// jamais contredire les panneaux.
	const lbPeriod = lbBoxQuarterShort
		? lbQuarterToPeriod(lbBoxQuarterShort)
		: lbLivePeriod;
	const lbPeriodAbbrev = lbBoxQuarterShort
		? lbBoxQuarterShort
		: lbPeriod <= 4
			? `Q${lbPeriod}`
			: lbPeriod === 5
				? "OT"
				: `${lbPeriod - 4}OT`;
	const lbBoxTime =
		typeof boxScore.current.time === "string" && boxScore.current.time
			? boxScore.current.time
			: "";
	// Horloge du bandeau : quand la 2D tourne, c'est l'horloge du terrain
	// (curseur du renderer, qui avance en continu au rythme du match) et non le
	// chrono du dernier play texte, qui resterait fige jusqu'au play suivant.
	// Au moment ou un play est affiche, les deux coincident (le play est joue
	// quand le curseur atteint son tick).
	const lbLiveTime =
		show2D && liveFrame ? lbFormatClock(liveFrame.gameClock) : "";
	const lbTime =
		lbLiveTime || lbBoxTime || lbFormatClock(liveFrame?.gameClock ?? 0);
	const lbGameClockSeconds = lbParseClock(lbTime);
	const lbShotClock = Math.max(0, Math.ceil(liveFrame?.shotClock ?? 24));
	const lbHomeAbbrev = lbHome?.abbrev ?? "HOM";
	const lbAwayAbbrev = lbAway?.abbrev ?? "AWY";
	const lbBoxPossession = boxScore.current.possession;
	const lbPossAbbrev =
		lbBoxPossession === 0 || lbBoxPossession === 1
			? (boxScore.current.teams?.[lbBoxPossession]?.abbrev ?? "")
			: liveFrame?.possession === 0
				? lbHomeAbbrev
				: liveFrame?.possession === 1
					? lbAwayAbbrev
					: "";
	const lbEngineLine = [
		"SimCast Live",
		zengm2dDescriptor?.engineVersion
			? `zengm2d ${zengm2dDescriptor.engineVersion}`
			: null,
		zengm2dDescriptor?.policyId ?? null,
	]
		.filter(Boolean)
		.join(" · ");

	const lbTeamStats = (team: any) => {
		const sumPlayers = (key: string): number =>
			((team?.players ?? []) as any[]).reduce(
				(total, player) => total + lbNum(player?.[key]),
				0,
			);
		const value = (key: string): number => {
			const teamValue = lbNum(team?.[key]);
			return teamValue > 0 ? teamValue : sumPlayers(key);
		};
		const fg = value("fg");
		const fga = value("fga");
		const tp = value("tp");
		const tpa = value("tpa");
		return {
			fg,
			fga,
			three: tp,
			tpa,
			fgPct: fga > 0 ? Math.round((fg / fga) * 100) : 0,
			tpPct: tpa > 0 ? Math.round((tp / tpa) * 100) : 0,
			reb: value("orb") + value("drb"),
			ast: value("ast"),
			tov: value("tov"),
		};
	};
	const lbStatsHome = lbTeamStats(lbHome);
	const lbStatsAway = lbTeamStats(lbAway);
	const lbCompare = (
		label: string,
		left: string,
		right: string,
		lv: number,
		rv: number,
	) => {
		const max = Math.max(lv, rv, 1);
		return {
			label,
			left,
			right,
			lw: Math.round((lv / max) * 100),
			rw: Math.round((rv / max) * 100),
		};
	};
	const lbCompareRows = [
		lbCompare(
			"FG%",
			`${lbStatsHome.fgPct}%`,
			`${lbStatsAway.fgPct}%`,
			lbStatsHome.fgPct,
			lbStatsAway.fgPct,
		),
		lbCompare(
			"3 pts",
			`${lbStatsHome.three}/${lbStatsHome.tpa}`,
			`${lbStatsAway.three}/${lbStatsAway.tpa}`,
			lbStatsHome.tpPct,
			lbStatsAway.tpPct,
		),
		lbCompare(
			"Rebonds",
			`${lbStatsHome.reb}`,
			`${lbStatsAway.reb}`,
			lbStatsHome.reb,
			lbStatsAway.reb,
		),
		lbCompare(
			"Passes",
			`${lbStatsHome.ast}`,
			`${lbStatsAway.ast}`,
			lbStatsHome.ast,
			lbStatsAway.ast,
		),
		lbCompare(
			"Ballons perdus",
			`${lbStatsHome.tov}`,
			`${lbStatsAway.tov}`,
			lbStatsHome.tov,
			lbStatsAway.tov,
		),
	];

	const lbPlayerName = (player: any): string =>
		player?.name ||
		`${player?.firstName ?? ""} ${player?.lastName ?? ""}`.trim() ||
		`#${player?.pid ?? "?"}`;
	const lbSuffixes = new Set(["jr", "jr.", "sr", "sr.", "ii", "iii", "iv"]);
	const lbLastName = (name: string): string => {
		const parts = name.trim().split(/\s+/);
		const tail = parts.at(-1) ?? name;
		return parts.length >= 2 && lbSuffixes.has(tail.toLowerCase())
			? `${parts.at(-2)} ${tail}`
			: tail;
	};
	const lbRotationTeam = v2
		? v2.info.userSide === 0
			? lbHome
			: lbAway
		: lbHome;
	const lbRotationColor = v2
		? v2.info.userSide === 0
			? lbHomeColor
			: lbAwayColor
		: lbHomeColor;
	const lbRotationTeamSide = v2 ? v2.info.userSide : 0;
	const lbBoxPlayers = (lbRotationTeam?.players ?? []) as any[];
	const lbBoxByPid = new Map<number, any>(
		lbBoxPlayers.map((player) => [Number(player?.pid), player]),
	);
	const lbFrameOnCourt = (liveFrame?.players ?? []).filter(
		(player) => player.team === lbRotationTeamSide,
	);
	const lbRotationAll = [...lbBoxPlayers].sort(
		(a, b) => lbNum(b?.min) - lbNum(a?.min) || lbNum(a?.pid) - lbNum(b?.pid),
	);
	const lbRotation: any[] = [];
	const lbSeenPids = new Set<number>();
	for (const framePlayer of lbFrameOnCourt) {
		const boxPlayer = lbBoxByPid.get(framePlayer.pid);
		if (boxPlayer) {
			lbRotation.push({ ...boxPlayer, __frame: framePlayer });
			lbSeenPids.add(Number(boxPlayer.pid));
		}
	}
	for (const boxPlayer of lbRotationAll) {
		if (lbRotation.length >= 5) {
			break;
		}
		const pid = Number(boxPlayer?.pid);
		if (!lbSeenPids.has(pid)) {
			lbRotation.push(boxPlayer);
			lbSeenPids.add(pid);
		}
	}
	const lbRotationMax = Math.max(
		1,
		...lbRotation.map((player) => lbNum(player?.min)),
	);
	const lbBench = lbRotationAll
		.filter((player) => !lbSeenPids.has(Number(player?.pid)))
		.slice(0, 4)
		.map((player) =>
			`${lbLastName(lbPlayerName(player))} ${player?.pos ?? ""}`.trim(),
		)
		.filter(Boolean);
	const lbRotationAbbrev = lbRotationTeam?.abbrev ?? lbHomeAbbrev;

	const lbFeedEntries = (playByPlayEntries.current ?? []).slice(0, 11);

	const lbPeriodSeconds = Math.max(
		60,
		lbNum(zengm2dDescriptor?.config?.periodSeconds) || 240,
	);
	const lbRegulationSeconds = lbPeriodSeconds * lbNumPeriods;
	const lbElapsedSeconds = Math.max(
		0,
		Math.min(
			lbRegulationSeconds,
			(Math.min(lbPeriod, lbNumPeriods + 1) - 1) * lbPeriodSeconds +
				(lbPeriodSeconds -
					Math.min(lbPeriodSeconds, Math.max(0, lbGameClockSeconds))),
		),
	);
	const lbIsOvertime = lbPeriod > lbNumPeriods;
	const lbQuarterFills = Array.from({ length: lbNumPeriods }, (_, index) => {
		const fill = lbIsOvertime
			? 100
			: Math.max(
					0,
					Math.min(
						1,
						(lbElapsedSeconds - index * lbPeriodSeconds) / lbPeriodSeconds,
					),
				) * 100;
		return { label: `Q${index + 1}`, fill };
	});
	const lbHeadPct = Math.max(
		0,
		Math.min(100, (lbElapsedSeconds / lbRegulationSeconds) * 100),
	);

	const lbRootStyle = {
		...(moduleStyle ?? {}),
		"--lb-home": lbHomeColor,
		"--lb-away": lbAwayColor,
		"--lb-team": lbRotationColor,
	} as CSSProperties;

	const lbActiveSet = v2Tactics?.offense?.activeSet ?? null;

	// Needs to return actual div, not fragment, for AutoAffix!!!
	return (
		<div
			className={clsx("live-module", show2D && "live-banc")}
			style={show2D ? lbRootStyle : moduleStyle}
		>
			{show2D ? (
				<>
					{confetti.display ? <Confetti colors={confetti.colors} /> : null}
					<header className="lb-top">
						<div className="lb-top-left">
							<button
								type="button"
								className="lb-btn lb-btn-ink"
								onClick={requestExit}
							>
								← Quitter
							</button>
							<div className="lb-title">
								<h1>
									{topbarHome} — {topbarAway}
								</h1>
								<p>{lbEngineLine}</p>
							</div>
						</div>
						<div
							className="lb-scoreline"
							aria-label={`${topbarHome} ${lbScoreHome}, ${topbarAway} ${lbScoreAway}, ${lbPeriodAbbrev} ${lbTime}`}
						>
							<div className="lb-sl-team is-home">
								{lbHomeLogo ? <img src={lbHomeLogo} alt="" /> : null}
								<span className="lb-ab">{lbHomeAbbrev}</span>
								<b className="lb-sc">{lbScoreHome}</b>
							</div>
							<div className="lb-sl-clock">
								<b className="lb-t">{lbTime}</b>
								<div className="lb-sl-meta">
									<span className="lb-q">{lbPeriodAbbrev}</span>
									<span className="lb-shot-tag">SHOT {lbShotClock}</span>
								</div>
							</div>
							<div className="lb-sl-team is-away">
								<b className="lb-sc">{lbScoreAway}</b>
								<span className="lb-ab">{lbAwayAbbrev}</span>
								{lbAwayLogo ? <img src={lbAwayLogo} alt="" /> : null}
							</div>
						</div>
						<div className="lb-top-actions">
							{v2 ? (
								<button
									type="button"
									className="lb-btn lb-btn-amber"
									onClick={() => {
										setStatsOpen(false);
										void handleTimeout();
									}}
									disabled={
										boxScore.current.gameOver ||
										v2Busy ||
										Boolean(v2Panel) ||
										v2.info.status === "finished" ||
										v2Remaining <= 0
									}
									title="Temps-mort : le jeu s'arrête, tu ajustes tes tactiques puis tu relances."
								>
									Temps-mort ({v2Remaining})
								</button>
							) : null}
							<button
								type="button"
								className="lb-btn"
								onClick={paused ? handlePlay : handlePause}
								disabled={
									boxScore.current.gameOver || Boolean(v2Panel) || v2Busy
								}
							>
								{paused ? "▶ Reprendre" : "❚❚ Pause"}
							</button>
							<button
								type="button"
								className="lb-btn"
								onClick={simulateToEnd}
								disabled={
									boxScore.current.gameOver || Boolean(v2Panel) || v2Busy
								}
							>
								{v2 ? "» Fin de période" : "» Simuler la fin"}
							</button>
							<button
								type="button"
								className="lb-btn"
								onClick={() => setStatsOpen((v) => !v)}
								aria-expanded={statsOpen}
								aria-controls="live-stats-drawer"
							>
								{statsOpen ? "Masquer stats" : "Stats"}
							</button>
						</div>
					</header>

					<main className="lb-main">
						<div className="lb-left">
							<section className="lb-panel lb-court-panel">
								<div className="lb-in">
									<div className="lb-panel-head">
										<h2>
											Terrain · Attaque {lbPossAbbrev || lbHomeAbbrev}
											{lbPossAbbrev ? " →" : ""}
										</h2>
										<div className="lb-chips">
											{lbPossAbbrev ? (
												<span className="lb-chip is-home">
													● Balle {lbPossAbbrev}
												</span>
											) : null}
											<span className="lb-chip is-amber">
												Shot clock {lbShotClock}
											</span>
											<span className="lb-chip">
												{lbPeriodAbbrev} · {lbTime}
											</span>
										</div>
									</div>
									<div className="lb-court-wrap">
										{Match2D ? (
											<Match2D
												className="lb-match2d"
												descriptor={zengm2dDescriptor!}
												homeAbbrev={match2dTeams?.home?.abbrev ?? "HOM"}
												awayAbbrev={match2dTeams?.away?.abbrev ?? "AWY"}
												homeName={
													match2dTeams?.home?.region && match2dTeams?.home?.name
														? `${match2dTeams.home.region} ${match2dTeams.home.name}`
														: undefined
												}
												awayName={
													match2dTeams?.away?.region && match2dTeams?.away?.name
														? `${match2dTeams.away.region} ${match2dTeams.away.name}`
														: undefined
												}
												homeColor={match2dTeams?.home?.colors?.[0]}
												awayColor={match2dTeams?.away?.colors?.[0]}
												homeLogo={
													match2dTeams?.home?.imgURLSmall ??
													match2dTeams?.home?.imgURL
												}
												awayLogo={
													match2dTeams?.away?.imgURLSmall ??
													match2dTeams?.away?.imgURL
												}
												homeCourtUrl={homeNbaTeam?.courtUrl}
												homeCourtApron={homeNbaTeam?.courtApron}
												hideScrubber
												hideInfo
												coaching={v2?.coaching}
												paused={paused}
												speed={Number.parseInt(speed)}
												targetTick={match2dClock.tick}
												tickPace={match2dClock.pace}
												onLiveState={setLiveFrame}
												tickAccessorRef={tickAccessorRef}
											/>
										) : null}
									</div>
								</div>
							</section>

							<section className="lb-panel lb-rotation">
								<div className="lb-in">
									<div className="lb-rot-head">
										<h2>Sur le terrain · {lbRotationAbbrev}</h2>
										{lbBench.length > 0 ? (
											<span className="lb-rot-bench">
												Banc : {lbBench.join(" · ")}
											</span>
										) : null}
									</div>
									<div className="lb-rot-grid">
										{lbRotation.length === 0 ? (
											<div className="lb-rot-empty">
												En attente du entre-deux…
											</div>
										) : (
											lbRotation.map((player: any) => {
												const minutes = Math.round(lbNum(player?.min));
												const framePlayer = player?.__frame;
												const hasEnergy =
													typeof framePlayer?.stamina === "number";
												const energy = hasEnergy
													? Math.max(
															0,
															Math.min(100, Math.round(framePlayer.stamina)),
														)
													: Math.max(
															0,
															Math.min(
																100,
																Math.round(
																	(lbNum(player?.min) / lbRotationMax) * 100,
																),
															),
														);
												const barPct = Math.max(4, energy);
												const badge =
													framePlayer?.jersey !== undefined &&
													framePlayer?.jersey !== null
														? String(framePlayer.jersey)
														: (player?.pos ?? "").slice(0, 2).toUpperCase() ||
															"–";
												return (
													<div className="lb-rot-card" key={player?.pid}>
														<div className="lb-rc-top">
															<span className="lb-rc-num">{badge}</span>
															<div className="lb-rc-id">
																<b>{lbLastName(lbPlayerName(player))}</b>
																<span>
																	{player?.pos ?? ""}
																	{minutes > 0 ? ` · ${minutes} MIN` : ""}
																</span>
															</div>
															<span className="lb-rc-pts">
																{Math.round(lbNum(player?.pts))}
																<small>PTS</small>
															</span>
														</div>
														<div className="lb-rc-bar">
															<i
																className={clsx(
																	energy < 55
																		? "is-low"
																		: energy < 70
																			? "is-mid"
																			: undefined,
																)}
																style={{ width: `${barPct}%` }}
															/>
														</div>
														<div className="lb-rc-foot">
															<span>
																{hasEnergy ? "Énergie" : "Temps de jeu"}
															</span>
															<span>{energy}%</span>
														</div>
													</div>
												);
											})
										)}
									</div>
								</div>
							</section>
						</div>

						<aside className="lb-right">
							<section className="lb-panel lb-tactics">
								<div className="lb-in">
									<div className="lb-panel-head">
										<h2>Consigne d'équipe</h2>
										<span className="lb-chip is-amber">
											{v2 ? `Temps-morts : ${v2Remaining}` : "Direct"}
										</span>
									</div>
									{v2 ? (
										<button
											type="button"
											className="lb-timeout-btn"
											onClick={() => {
												setStatsOpen(false);
												void handleTimeout();
											}}
											disabled={
												boxScore.current.gameOver ||
												v2Busy ||
												Boolean(v2Panel) ||
												v2.info.status === "finished" ||
												v2Remaining <= 0
											}
										>
											<span>Demander un temps-mort</span>
											<small>{v2Busy ? "…" : "RÉGLER LES TACTIQUES →"}</small>
										</button>
									) : null}
									<div
										className="lb-tactics-line"
										aria-label="Systèmes disponibles, modifiables pendant un temps-mort"
									>
										<span className="lb-tactics-k">Systèmes</span>
										{PLAY_PRESETS.slice(0, 3).map((preset) => (
											<span
												key={preset.name}
												className={clsx(
													"lb-tac-chip",
													lbActiveSet === preset.name && "is-on",
												)}
											>
												{preset.name}
											</span>
										))}
									</div>
									<div className="lb-tac-note">
										Système actif : <b>{lbActiveSet ?? "Adaptatif"}</b> · Tempo{" "}
										{v2Tactics?.offense?.tempo ?? 50} · Défense{" "}
										{(() => {
											const coverage = v2Tactics?.defense?.coverage;
											if (!coverage) {
												return "Drop";
											}
											const drop = lbNum(coverage.drop);
											const sw = lbNum(coverage.switch);
											const ice = lbNum(coverage.ice);
											return drop >= sw && drop >= ice
												? "Drop"
												: sw >= ice
													? "Switch"
													: "Ice";
										})()}
									</div>
								</div>
							</section>

							<section className="lb-panel lb-feed">
								<div className="lb-in">
									<div className="lb-panel-head">
										<h2>Fil du match</h2>
										<span className="lb-chip">
											{lbPeriodAbbrev} · {lbFeedEntries.length} actions
										</span>
									</div>
									<div className="lb-feed-list">
										{lbFeedEntries.length === 0 ? (
											<div className="lb-feed-empty">
												En attente du entre-deux…
											</div>
										) : (
											lbFeedEntries.map((entry: any, index: number) => (
												<div
													key={entry.key}
													className={clsx(
														"lb-feed-item",
														index === 0 && "is-now",
													)}
													style={{
														borderLeftColor:
															index === 0
																? "#ffb020"
																: entry.t === 0
																	? lbAwayColor
																	: lbHomeColor,
													}}
												>
													<span className="lb-ft">{entry.time}</span>
													<span className="lb-fx">{entry.text}</span>
													<span className="lb-fs">
														{entry.homeAwayScore
															? `${entry.homeAwayScore[0]}–${entry.homeAwayScore[1]}`
															: (entry.score ?? "")}
													</span>
												</div>
											))
										)}
									</div>
								</div>
							</section>

							<section className="lb-panel lb-compare">
								<div className="lb-in">
									<div className="lb-panel-head">
										<h2>Comparaison live</h2>
										<div className="lb-chips">
											<span className="lb-chip is-home">{lbHomeAbbrev}</span>
											<span className="lb-chip is-away">{lbAwayAbbrev}</span>
										</div>
									</div>
									<div className="lb-cmp-list">
										{lbCompareRows.map((row) => (
											<div className="lb-cmp-row" key={row.label}>
												<span className="lb-l">{row.left}</span>
												<span className="lb-bar l">
													<i style={{ width: `${row.lw}%` }} />
												</span>
												<span className="lb-k">{row.label}</span>
												<span className="lb-bar r">
													<i style={{ width: `${row.rw}%` }} />
												</span>
												<span className="lb-r">{row.right}</span>
											</div>
										))}
									</div>
								</div>
							</section>
						</aside>
					</main>

					<footer className="lb-timeline" aria-label="Contrôles de lecture">
						<div className="lb-timeline-in">
							<button
								type="button"
								className="lb-tl-play"
								onClick={paused ? handlePlay : handlePause}
								disabled={
									boxScore.current.gameOver || Boolean(v2Panel) || v2Busy
								}
								aria-label={paused ? "Reprendre" : "Pause"}
							>
								{paused ? "▶" : "❚❚"}
							</button>
							<div className="lb-tl-speed">
								<span className="lb-tl-speed-chip">Vitesse ×{speed}</span>
								<input
									type="range"
									min="1"
									max="33"
									step="1"
									value={speed}
									onChange={handleSpeedChange}
									title="Vitesse"
									aria-label="Vitesse de lecture"
								/>
							</div>
							<span className="lb-tl-time">
								<b>{lbPeriodAbbrev}</b> · {lbTime} · {lbHomeAbbrev}{" "}
								{lbScoreHome}–{lbScoreAway} {lbAwayAbbrev}
							</span>
							<div className="lb-tl-track" aria-hidden="true">
								<div className="lb-tl-segs">
									{lbQuarterFills.map((quarter) => (
										<div
											key={quarter.label}
											className={clsx(
												"lb-tl-q",
												quarter.fill > 0 && quarter.fill < 100 && "is-current",
											)}
										>
											<i style={{ width: `${quarter.fill}%` }} />
											<em>{quarter.label}</em>
										</div>
									))}
								</div>
								<span
									className="lb-tl-head"
									style={{ left: `${lbHeadPct}%` }}
								/>
							</div>
						</div>
					</footer>

					<LiveStatsDrawer
						open={statsOpen}
						onClose={() => setStatsOpen(false)}
						boxScore={boxScore.current}
						defaultTeamAbbrev={lbRotationTeam?.abbrev ?? lbHomeAbbrev}
					/>
				</>
			) : (
				<>
					<header className="live-module-topbar">
						<div className="live-module-title">
							<span
								className={clsx(
									"live-module-dot",
									!paused && !boxScore.current.gameOver && "is-live",
								)}
								aria-hidden="true"
							/>
							<div className="live-module-heading">
								<span className="live-module-match">{topbarTitle}</span>
								<span className="live-module-sub">
									SimCast Live ·{" "}
									{boxScore.current.gameOver
										? "Match terminé"
										: `${boxScore.current.quarterShort ?? ""} ${boxScore.current.time ?? ""}`}
								</span>
							</div>
						</div>
						<div
							className="live-module-engine"
							aria-label="Moteur de simulation"
						>
							<span className="live-engine-chip">
								Moteur 2D
								<b>
									{zengm2dDescriptor
										? `zengm2d ${zengm2dDescriptor.engineVersion}`
										: "natif"}
								</b>
							</span>
							{zengm2dDescriptor ? (
								<span className="live-engine-chip">
									IA <b>{zengm2dDescriptor.policyId}</b>
								</span>
							) : null}
							<span className="live-engine-chip">
								Parcours <b>temps réel</b>
							</span>
						</div>
						<div className="live-module-status">
							{boxScore.current.gameOver
								? "Terminé"
								: paused
									? "En pause"
									: "En direct"}
						</div>
						<div className="live-module-actions">
							<button
								type="button"
								className="live-module-action"
								onClick={requestExit}
							>
								← Quitter
							</button>
							{v2 ? (
								<button
									type="button"
									className="live-module-action live-module-action-timeout"
									onClick={handleTimeout}
									disabled={
										boxScore.current.gameOver ||
										v2Busy ||
										Boolean(v2Panel) ||
										v2.info.status === "finished" ||
										v2Remaining <= 0
									}
									title="Temps-mort : le jeu s'arrête, tu ajustes tes tactiques puis tu relances."
								>
									Temps-mort ({v2Remaining})
								</button>
							) : null}
							<button
								type="button"
								className="live-module-action"
								onClick={paused ? handlePlay : handlePause}
								disabled={
									boxScore.current.gameOver || Boolean(v2Panel) || v2Busy
								}
							>
								{paused ? "▶ Reprendre" : "❚❚ Pause"}
							</button>
							<button
								type="button"
								className="live-module-action live-module-action-primary"
								onClick={simulateToEnd}
								disabled={
									boxScore.current.gameOver || Boolean(v2Panel) || v2Busy
								}
							>
								{v2 ? "» Fin de période" : "» Simuler la fin"}
							</button>
							<button
								type="button"
								className="live-module-action"
								onClick={() => setStatsOpen((v) => !v)}
								aria-expanded={statsOpen}
								aria-controls="live-stats-drawer"
							>
								{statsOpen ? "Masquer stats" : "Stats"}
							</button>
						</div>
					</header>
					<div className="live-module-content">
						{confetti.display ? <Confetti colors={confetti.colors} /> : null}

						<div className="row" ref={scrollTop}>
							{show2D ? (
								<>
									<div className="col-12">
										<div className="live-broadcast mb-3">
											{Match2D ? (
												<Match2D
													descriptor={zengm2dDescriptor!}
													homeAbbrev={match2dTeams?.home?.abbrev ?? "HOM"}
													awayAbbrev={match2dTeams?.away?.abbrev ?? "AWY"}
													homeName={
														match2dTeams?.home?.region &&
														match2dTeams?.home?.name
															? `${match2dTeams.home.region} ${match2dTeams.home.name}`
															: undefined
													}
													awayName={
														match2dTeams?.away?.region &&
														match2dTeams?.away?.name
															? `${match2dTeams.away.region} ${match2dTeams.away.name}`
															: undefined
													}
													homeColor={match2dTeams?.home?.colors?.[0]}
													awayColor={match2dTeams?.away?.colors?.[0]}
													homeLogo={
														match2dTeams?.home?.imgURLSmall ??
														match2dTeams?.home?.imgURL
													}
													awayLogo={
														match2dTeams?.away?.imgURLSmall ??
														match2dTeams?.away?.imgURL
													}
													homeCourtUrl={homeNbaTeam?.courtUrl}
													homeCourtApron={homeNbaTeam?.courtApron}
													hideScrubber
													hideInfo
													coaching={v2?.coaching}
													paused={paused}
													speed={Number.parseInt(speed)}
													targetTick={match2dClock.tick}
													tickPace={match2dClock.pace}
													onLiveState={setLiveFrame}
													tickAccessorRef={tickAccessorRef}
												/>
											) : null}
											<BroadcastBar
												boxScore={boxScore.current}
												entries={playByPlayEntries.current.slice(0, 3)}
												paused={paused}
												gameOver={boxScore.current.gameOver}
												onPlay={handlePlay}
												onPause={handlePause}
												onNext={handleNextPlay}
												fastForwards={fastForwardMenuItems}
												speed={speed}
												onSpeedChange={handleSpeedChange}
												statsOpen={statsOpen}
												onToggleStats={() => setStatsOpen((v) => !v)}
												homeTeam={match2dTeams?.home}
												awayTeam={match2dTeams?.away}
												liveState={liveFrame}
											/>
											<LiveStatsDrawer
												open={statsOpen}
												onClose={() => setStatsOpen(false)}
												boxScore={boxScore.current}
											/>
										</div>
									</div>
								</>
							) : (
								<>
									<div className="col-md-9">
										{boxScore.current.gid >= 0 ? (
											<div
												className="live-game-sticky mb-3"
												ref={setLiveGameStickyDiv}
											>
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
														{!isSport("football") ? (
															<>
																<button
																	className="btn btn-light-bordered"
																	onClick={() => {
																		document
																			.getElementById("scroll-team-1")
																			?.scrollIntoView();
																	}}
																>
																	{boxScore.current.teams[0].abbrev}
																</button>
																<button
																	className="btn btn-light-bordered"
																	onClick={() => {
																		document
																			.getElementById("scroll-team-2")
																			?.scrollIntoView();
																	}}
																>
																	{boxScore.current.teams[1].abbrev}
																</button>
															</>
														) : null}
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
										{boxScoreNode}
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
											{playByPlayNode}
										</div>
									</div>
								</>
							)}
						</div>
					</div>
				</>
			)}
			{exitDialog ? (
				<div
					className="live-exit-backdrop"
					role="presentation"
					onClick={(event) => {
						if (event.target === event.currentTarget) {
							closeExitDialog(true);
						}
					}}
				>
					<div
						className="live-exit-dialog"
						role="dialog"
						aria-modal="true"
						aria-labelledby="live-exit-title"
					>
						<div className="live-exit-eyebrow">
							{show2D ? "Couper le direct · Le Banc" : "Match en direct"}
						</div>
						<h2 id="live-exit-title">
							{show2D ? "Quitter le banc ?" : "Quitter le direct ?"}
						</h2>
						{exitSummary.trim() ? (
							<p className="live-exit-summary">{exitSummary}</p>
						) : null}
						<p className="live-exit-text">
							{v2 ? (
								<>
									Le match est en direct et son résultat n’est pas encore
									enregistré. Tu peux l’abandonner (il reste au calendrier) ou
									le terminer et sauvegarder la lecture pour la reprendre plus
									tard.
								</>
							) : (
								<>
									Le résultat final est déjà enregistré dans la ligue. Tu peux
									terminer le match maintenant ou mettre la lecture de côté pour
									la reprendre plus tard.
								</>
							)}
						</p>
						{saveError ? <p className="live-exit-error">{saveError}</p> : null}
						<div className="live-exit-actions">
							{v2 ? (
								<>
									<button
										type="button"
										className="live-exit-option live-exit-option-primary"
										onClick={handleExitSave}
									>
										<span className="live-exit-option-title">
											Sauvegarder pour plus tard
										</span>
										<span className="live-exit-option-desc">
											Terminer le match, enregistrer le résultat et reprendre la
											lecture plus tard depuis l’accueil.
										</span>
									</button>
									<button
										type="button"
										className="live-exit-option"
										onClick={handleExitAutoSim}
									>
										<span className="live-exit-option-title">
											Abandonner le match
										</span>
										<span className="live-exit-option-desc">
											Fermer le direct sans enregistrer de résultat.
										</span>
									</button>
									<button
										type="button"
										className="live-exit-option live-exit-option-ghost"
										onClick={() => closeExitDialog(true)}
									>
										Continuer à regarder
									</button>
								</>
							) : (
								<>
									<button
										type="button"
										className="live-exit-option live-exit-option-primary"
										onClick={handleExitAutoSim}
									>
										<span className="live-exit-option-title">
											Simuler automatiquement
										</span>
										<span className="live-exit-option-desc">
											Terminer le match maintenant et afficher le résultat
											définitif.
										</span>
									</button>
									<button
										type="button"
										className="live-exit-option"
										onClick={handleExitSave}
									>
										<span className="live-exit-option-title">
											Sauvegarder pour plus tard
										</span>
										<span className="live-exit-option-desc">
											Conserver cette lecture et la reprendre depuis l’accueil.
										</span>
									</button>
									<button
										type="button"
										className="live-exit-option live-exit-option-ghost"
										onClick={() => closeExitDialog(true)}
									>
										Continuer à regarder
									</button>
								</>
							)}
						</div>
					</div>
				</div>
			) : null}
			{v2 && v2Panel && v2Tactics ? (
				<CoachingPanel
					key={`${v2Panel.mode}-${v2Panel.tick ?? v2.info.completedPeriod}`}
					mode={v2Panel.mode}
					info={v2.info}
					tactics={v2Tactics}
					periodTitle={v2PeriodTitle}
					busy={v2Busy}
					error={v2Error}
					onResume={handleV2Resume}
				/>
			) : null}
		</div>
	);
};

const LiveGameWrapper = (props: View<"liveGame">) => {
	useTitleBar({ title: "Live Game Simulation", hideNewWindow: true });

	return <LiveGame {...props} />;
};

export const LiveGameSaved = () => {
	useTitleBar({ title: "Live Game Simulation", hideNewWindow: true });
	const lid = getLidFromPath();
	const [snapshot] = useState<SavedLiveGame | null>(() =>
		loadSavedLiveGame(lid),
	);

	if (!snapshot) {
		return (
			<div className="live-module">
				<header className="live-module-topbar">
					<button
						type="button"
						className="live-module-exit"
						onClick={() => {
							void realtimeUpdate(
								[],
								lid > 0 ? `/l/${lid}/daily_schedule` : "/",
							);
						}}
					>
						<span aria-hidden="true">←</span> Quitter
					</button>
					<div className="live-module-title">
						<span className="live-module-match">Match sauvegardé</span>
					</div>
				</header>
				<div className="live-module-empty">
					<h2>Aucun match en direct sauvegardé</h2>
					<p>
						La sauvegarde a expiré ou a été supprimée. Retourne au calendrier
						pour regarder un nouveau match.
					</p>
					<button
						type="button"
						className="live-exit-option live-exit-option-primary"
						onClick={() => {
							void realtimeUpdate(
								[],
								lid > 0 ? `/l/${lid}/daily_schedule` : "/",
							);
						}}
					>
						<span className="live-exit-option-title">Retour au calendrier</span>
					</button>
				</div>
			</div>
		);
	}

	return <LiveGame {...((snapshot.payload ?? {}) as any)} resume={snapshot} />;
};

export default LiveGameWrapper;
