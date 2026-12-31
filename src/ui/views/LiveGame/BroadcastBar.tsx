import type { ChangeEvent, ReactNode } from "react";
import {
	PlayPauseNext,
	type FastForward,
} from "../../components/PlayPauseNext.tsx";

/**
 * Console broadcast sous la visionneuse 2D, alignee sur la maquette validee :
 * un seul bandeau bas sombre — blocs equipe colores + score, horloge/quart,
 * shot clock, 2 dernieres actions, controles, bouton STATS (tiroir lateral).
 */
export type BroadcastPlayEntry = {
	key: number;
	text: ReactNode;
	time?: string;
	t?: 0 | 1;
};

type TeamLike = {
	abbrev?: string;
	region?: string;
	name?: string;
	colors?: string[];
	imgURL?: string;
	imgURLSmall?: string;
	pts?: number;
};

type LiveState = {
	score: [number, number];
	gameClock: number;
	period: number;
	shotClock: number;
	possession: number | null;
};

const formatClock = (seconds: number): string => {
	const safe = Math.max(0, Math.floor(seconds));
	const m = Math.floor(safe / 60);
	const s = safe % 60;
	return `${m}:${String(s).padStart(2, "0")}`;
};

const periodLabel = (period: number): string => {
	if (period <= 4) {
		return `Q${period}`;
	}
	const ot = period - 4;
	return ot === 1 ? "OT" : `${ot}OT`;
};

type BroadcastBarProps = {
	boxScore: any;
	entries: BroadcastPlayEntry[];
	paused: boolean;
	gameOver: boolean;
	onPlay: () => void;
	onPause: () => void;
	onNext: () => void;
	fastForwards: FastForward[];
	speed: string;
	onSpeedChange: (event: ChangeEvent<HTMLInputElement>) => void;
	statsOpen?: boolean;
	onToggleStats?: () => void;
	homeTeam?: TeamLike;
	awayTeam?: TeamLike;
	liveState?: LiveState | null;
};

const BroadcastBar = ({
	boxScore,
	entries,
	paused,
	gameOver,
	onPlay,
	onPause,
	onNext,
	fastForwards,
	speed,
	onSpeedChange,
	statsOpen = false,
	onToggleStats,
	homeTeam,
	awayTeam,
	liveState,
}: BroadcastBarProps) => {
	const teams: any[] = boxScore?.teams ?? [];
	const homeAbbrev =
		homeTeam?.abbrev ?? teams[1]?.abbrev ?? teams[0]?.abbrev ?? "HOM";
	const awayAbbrev =
		awayTeam?.abbrev ?? teams[0]?.abbrev ?? teams[1]?.abbrev ?? "AWY";
	const scoreHome = liveState?.score?.[0] ?? homeTeam?.pts ?? 0;
	const scoreAway = liveState?.score?.[1] ?? awayTeam?.pts ?? 0;
	const clock = formatClock(liveState?.gameClock ?? 0);
	const period = periodLabel(liveState?.period ?? 1);
	const shot = Math.max(0, Math.ceil(liveState?.shotClock ?? 0));
	const possAbbrev =
		liveState?.possession === 0
			? homeAbbrev
			: liveState?.possession === 1
				? awayAbbrev
				: "";
	const homeColor = homeTeam?.colors?.[0] ?? "#0c6b4a";
	const awayColor = awayTeam?.colors?.[0] ?? "#124e86";

	const teamBlock = (
		key: string,
		team: TeamLike | undefined,
		abbrev: string,
		score: number,
		color: string,
	) => (
		<div
			className="lb-team"
			key={key}
			style={{
				background: `linear-gradient(90deg, ${color}, color-mix(in srgb, ${color} 72%, #06090d))`,
			}}
		>
			{team?.imgURLSmall || team?.imgURL ? (
				<img src={team.imgURLSmall ?? team.imgURL} alt="" />
			) : null}
			<span className="ab">{abbrev}</span>
			<span className="sc">{score}</span>
		</div>
	);

	return (
		<div className="live-broadcast-bar">
			{teamBlock("home", homeTeam, homeAbbrev, scoreHome, homeColor)}
			<div className="lb-clock">
				<span className="clock">{clock}</span>
				<span className="q">
					{period}
					{possAbbrev ? ` · ${possAbbrev} BALL` : ""}
				</span>
			</div>
			<div className="lb-shot" aria-label={`Shot clock ${shot}`}>
				<span>{shot}</span>
			</div>
			{teamBlock("away", awayTeam, awayAbbrev, scoreAway, awayColor)}
			<div className="lb-mid">
				{entries.length === 0 ? (
					<span className="lb-play">Awaiting tip-off…</span>
				) : (
					entries.slice(0, 2).map((entry) => (
						<span className="lb-play" key={entry.key}>
							{entry.time ? <span className="time">{entry.time}</span> : null}
							{entry.text}
						</span>
					))
				)}
			</div>
			<div className="lb-controls">
				<PlayPauseNext
					disabled={gameOver}
					fastForwardAlignRight
					fastForwards={fastForwards}
					onPlay={onPlay}
					onPause={onPause}
					onNext={onNext}
					paused={paused}
					titlePlay="Resume Simulation"
					titlePause="Pause Simulation"
					titleNext="Show Next Play"
				/>
				<input
					type="range"
					className="form-range lb-speed"
					min="1"
					max="33"
					step="1"
					value={speed}
					onChange={onSpeedChange}
					title="Speed"
					aria-label="Speed"
				/>
			</div>
			{onToggleStats ? (
				<button
					type="button"
					className={`live-broadcast-stats${statsOpen ? " is-open" : ""}`}
					onClick={onToggleStats}
					aria-expanded={statsOpen}
					aria-controls="live-stats-drawer"
				>
					{statsOpen ? "FERMER ▸" : "▲ STATS"}
				</button>
			) : null}
		</div>
	);
};

export default BroadcastBar;
