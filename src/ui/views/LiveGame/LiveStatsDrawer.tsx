import { useState } from "react";

/**
 * Scoreboard coulissable : tiroir lateral droit sur la vue live 2D.
 * Contient le box score avance (stats d'equipe et stats individuelles)
 * calcule a partir du box score live (mutations en place -> re-render a
 * chaque action via le parent).
 */

const num = (value: unknown): number => {
	const n = typeof value === "number" ? value : Number(value);
	return Number.isFinite(n) ? n : 0;
};

const pct = (value: number): string =>
	Number.isFinite(value) ? value.toFixed(1) : "0.0";

const plusMinus = (value: number): string =>
	`${value >= 0 ? "+" : ""}${Math.round(value)}`;

type TeamStats = {
	pts: number;
	poss: number;
	ortg: number;
	drtg: number;
	net: number;
	pace: number;
	efg: number;
	ts: number;
	tovPct: number;
	orbPct: number;
	rebPct: number;
	ftr: number;
	astPct: number;
};

const computeTeam = (team: any, opp: any): TeamStats => {
	const pts = num(team.pts);
	const oppPts = num(opp.pts);
	const fga = num(team.fga);
	const fta = num(team.fta);
	const fg = num(team.fg);
	const tp = num(team.tp);
	const tov = num(team.tov);
	const orb = num(team.orb);
	const drb = num(team.drb);
	const ast = num(team.ast);
	const poss = Math.max(1, fga + 0.44 * fta - orb + tov);
	const oppPoss = Math.max(
		1,
		num(opp.fga) + 0.44 * num(opp.fta) - num(opp.orb) + num(opp.tov),
	);
	const playerMin = (team.players ?? []).reduce(
		(sum: number, p: any) => sum + num(p.min),
		0,
	);
	const elapsed = Math.max(1, playerMin / 5);
	const ortg = (pts / poss) * 100;
	const drtg = (oppPts / oppPoss) * 100;
	const totalReb = orb + drb + num(opp.orb) + num(opp.drb);
	return {
		pts,
		poss,
		ortg,
		drtg,
		net: ortg - drtg,
		pace: (poss / elapsed) * 48,
		efg: fga > 0 ? ((fg + 0.5 * tp) / fga) * 100 : 0,
		ts: fga + 0.44 * fta > 0 ? (pts / (2 * (fga + 0.44 * fta))) * 100 : 0,
		tovPct:
			fga + 0.44 * fta + tov > 0 ? (tov / (fga + 0.44 * fta + tov)) * 100 : 0,
		orbPct: orb + num(opp.drb) > 0 ? (orb / (orb + num(opp.drb))) * 100 : 0,
		rebPct: totalReb > 0 ? ((orb + drb) / totalReb) * 100 : 0,
		ftr: fga > 0 ? (fta / fga) * 100 : 0,
		astPct: fg > 0 ? (ast / fg) * 100 : 0,
	};
};

type PlayerRow = {
	pid: number;
	name: string;
	pos: string;
	min: number;
	pts: number;
	reb: number;
	ast: number;
	stl: number;
	blk: number;
	tov: number;
	pm: number;
	fg: number;
	fga: number;
	tp: number;
	tpa: number;
	ft: number;
	fta: number;
	ts: number;
	usg: number;
	astPct: number;
	orbPct: number;
	drbPct: number;
	stlPct: number;
	blkPct: number;
	tovPct: number;
};

const computePlayers = (team: any, opp: any): PlayerRow[] => {
	const players = (team.players ?? []) as any[];
	const teamMin = players.reduce((sum, p) => sum + num(p.min), 0);
	const teamFga = num(team.fga);
	const teamFta = num(team.fta);
	const teamFg = num(team.fg);
	const teamTov = num(team.tov);
	const teamOrb = num(team.orb);
	const teamDrb = num(team.drb);
	const oppOrb = num(opp.orb);
	const oppDrb = num(opp.drb);
	const oppFga = num(opp.fga);
	const oppPoss = Math.max(
		1,
		num(opp.fga) + 0.44 * num(opp.fta) - num(opp.orb) + num(opp.tov),
	);
	const teamWeight = teamMin > 0 ? teamMin / 5 : 0;

	return players
		.map((p): PlayerRow => {
			const min = num(p.min);
			const fga = num(p.fga);
			const fta = num(p.fta);
			const tov = num(p.tov);
			const name =
				p.name ||
				`${p.firstName ?? ""} ${p.lastName ?? ""}`.trim() ||
				`#${p.pid ?? "?"}`;
			return {
				pid: num(p.pid),
				name,
				pos: p.pos ?? "",
				min,
				pts: num(p.pts),
				reb: num(p.orb) + num(p.drb),
				ast: num(p.ast),
				stl: num(p.stl),
				blk: num(p.blk),
				tov,
				pm: num(p.pm),
				fg: num(p.fg),
				fga,
				tp: num(p.tp),
				tpa: num(p.tpa),
				ft: num(p.ft),
				fta,
				ts:
					fga + 0.44 * fta > 0
						? (num(p.pts) / (2 * (fga + 0.44 * fta))) * 100
						: 0,
				usg:
					teamFga + 0.44 * teamFta + teamTov > 0 && min > 0
						? ((fga + 0.44 * fta + tov) * teamWeight * 100) /
							(teamFga + 0.44 * teamFta + teamTov) /
							min
						: 0,
				astPct:
					teamFg - num(p.fg) > 0 && min > 0
						? (num(p.ast) * teamWeight * 100) / (min * (teamFg - num(p.fg)))
						: 0,
				orbPct:
					teamOrb + oppDrb > 0 && min > 0
						? (num(p.orb) * teamWeight * 100) / (min * (teamOrb + oppDrb))
						: 0,
				drbPct:
					teamDrb + oppOrb > 0 && min > 0
						? (num(p.drb) * teamWeight * 100) / (min * (teamDrb + oppOrb))
						: 0,
				stlPct: min > 0 ? (num(p.stl) * teamWeight * 100) / (min * oppPoss) : 0,
				blkPct:
					oppFga > 0 && min > 0
						? (num(p.blk) * teamWeight * 100) / (min * oppFga)
						: 0,
				tovPct:
					fga + 0.44 * fta + tov > 0
						? (tov / (fga + 0.44 * fta + tov)) * 100
						: 0,
			};
		})
		.sort((a, b) => b.min - a.min || a.pid - b.pid);
};

const TEAM_METRICS: Array<{
	key: keyof TeamStats;
	label: string;
	digits: number;
	plus?: boolean;
}> = [
	{ key: "ortg", label: "ORTG", digits: 1 },
	{ key: "drtg", label: "DRTG", digits: 1 },
	{ key: "net", label: "NET", digits: 1, plus: true },
	{ key: "pace", label: "PACE", digits: 1 },
	{ key: "efg", label: "eFG%", digits: 1 },
	{ key: "ts", label: "TS%", digits: 1 },
	{ key: "tovPct", label: "TOV%", digits: 1 },
	{ key: "orbPct", label: "ORB%", digits: 1 },
	{ key: "ftr", label: "FTR", digits: 1 },
	{ key: "astPct", label: "AST%", digits: 1 },
	{ key: "rebPct", label: "REB%", digits: 1 },
	{ key: "poss", label: "POSS", digits: 0 },
];

const MIN_POSS_FOR_RATES = 6;

const LiveStatsDrawer = ({
	open,
	onClose,
	boxScore,
	defaultTeamAbbrev,
}: {
	open: boolean;
	onClose: () => void;
	boxScore: any;
	defaultTeamAbbrev?: string;
}) => {
	const teams: any[] = boxScore?.teams ?? [];
	const [tab, setTab] = useState<string>(() => {
		const index = teams.findIndex(
			(team: any) => team?.abbrev === defaultTeamAbbrev,
		);
		return index >= 0 ? String(index) : "0";
	});
	if (teams.length < 2) {
		return null;
	}
	const selectedIndex = tab === "team" ? 0 : Number(tab);
	const team = teams[selectedIndex] ?? teams[0];
	const opp = teams[selectedIndex === 0 ? 1 : 0] ?? teams[1];
	const stats = computeTeam(team, opp);
	const oppStats = computeTeam(opp, team);
	const statsFirst = computeTeam(teams[0], teams[1]);
	const statsSecond = computeTeam(teams[1], teams[0]);
	const sampleOk = stats.poss >= MIN_POSS_FOR_RATES;
	const sampleOkOpp = oppStats.poss >= MIN_POSS_FOR_RATES;
	const sampleOkFirst = statsFirst.poss >= MIN_POSS_FOR_RATES;
	const sampleOkSecond = statsSecond.poss >= MIN_POSS_FOR_RATES;
	const fmtMetric = (
		metric: (typeof TEAM_METRICS)[number],
		value: number,
		reliable: boolean,
	) => {
		if (!reliable && metric.key !== "poss") {
			return "—";
		}
		return `${metric.plus && value >= 0 ? "+" : ""}${value.toFixed(metric.digits)}`;
	};
	const players = computePlayers(team, opp);

	const teamCard = (t: any, opposite: any) => (
		<div className="live-stats-team-card" key={t.abbrev}>
			{t.imgURLSmall || t.imgURL ? (
				<img src={t.imgURLSmall ?? t.imgURL} alt="" />
			) : null}
			<div>
				<div className="live-stats-team-name">
					{t.region ? `${t.region} ${t.name ?? ""}` : t.abbrev}
				</div>
				<div className="live-stats-team-sub">
					{t.abbrev} · {t.pts ?? 0} PTS
				</div>
			</div>
			<span className="live-stats-team-score">{t.pts ?? 0}</span>
		</div>
	);

	return (
		<aside
			id="live-stats-drawer"
			className={`live-stats-drawer${open ? " open" : ""}`}
			aria-hidden={!open}
			aria-label="Feuille de match"
		>
			<div className="live-stats-head">
				<span className="live-stats-title">Feuille de match</span>
				<div className="live-stats-tabs" role="tablist">
					{teams.map((t, index) => (
						<button
							key={t.abbrev ?? index}
							type="button"
							role="tab"
							aria-selected={tab === String(index)}
							className={tab === String(index) ? "on" : undefined}
							onClick={() => setTab(String(index))}
						>
							{t.abbrev}
						</button>
					))}
					<button
						type="button"
						role="tab"
						aria-selected={tab === "team"}
						className={tab === "team" ? "on" : undefined}
						onClick={() => setTab("team")}
					>
						Équipe
					</button>
				</div>
				<button
					type="button"
					className="live-stats-close"
					onClick={onClose}
					aria-label="Fermer la feuille de match"
				>
					✕
				</button>
			</div>

			<div className="live-stats-body">
				{tab === "team" ? (
					<>
						<div className="live-stats-cards">
							{teamCard(teams[0], teams[1])}
							{teamCard(teams[1], teams[0])}
						</div>
						<div className="live-stats-section-label">Comparaison avancée</div>
						{!sampleOkFirst || !sampleOkSecond ? (
							<div className="live-stats-note">
								Échantillon trop faible : les statistiques avancées
								s&apos;affichent après {MIN_POSS_FOR_RATES} possessions.
							</div>
						) : null}
						<div className="live-stats-metrics two">
							{TEAM_METRICS.map((metric) => {
								const a = statsFirst[metric.key];
								const b = statsSecond[metric.key];
								return (
									<div className="live-stats-metric" key={metric.key}>
										<div className="k">{metric.label}</div>
										<div className="v">
											<span>{fmtMetric(metric, a, sampleOkFirst)}</span>
											<span>{fmtMetric(metric, b, sampleOkSecond)}</span>
										</div>
									</div>
								);
							})}
						</div>
					</>
				) : (
					<>
						<div className="live-stats-cards">{teamCard(team, opp)}</div>
						{!sampleOk || !sampleOkOpp ? (
							<div className="live-stats-note">
								Échantillon trop faible : les statistiques avancées
								s&apos;affichent après {MIN_POSS_FOR_RATES} possessions.
							</div>
						) : null}
						<div className="live-stats-metrics">
							{TEAM_METRICS.map((metric) => {
								const value = stats[metric.key];
								const oppValue = oppStats[metric.key];
								return (
									<div className="live-stats-metric" key={metric.key}>
										<div className="k">{metric.label}</div>
										<div className="v">
											<span>{fmtMetric(metric, value, sampleOk)}</span>
											<span>{fmtMetric(metric, oppValue, sampleOkOpp)}</span>
										</div>
									</div>
								);
							})}
						</div>
						<div className="live-stats-table-wrap">
							<table className="live-stats-table">
								<thead>
									<tr>
										<th>JOUEUR</th>
										<th>MIN</th>
										<th>PTS</th>
										<th>REB</th>
										<th>AST</th>
										<th>STL</th>
										<th>BLK</th>
										<th>TOV</th>
										<th>+/-</th>
										<th>FG</th>
										<th>3P</th>
										<th>FT</th>
										<th>TS%</th>
										<th>USG%</th>
										<th>AST%</th>
										<th>ORB%</th>
										<th>DRB%</th>
										<th>STL%</th>
										<th>BLK%</th>
										<th>TOV%</th>
									</tr>
								</thead>
								<tbody>
									{players.map((p) => (
										<tr key={p.pid}>
											<td className="nm">
												{p.name} <span className="pos">{p.pos}</span>
											</td>
											<td>{Math.round(p.min)}</td>
											<td className="hi">{p.pts}</td>
											<td>{p.reb}</td>
											<td>{p.ast}</td>
											<td>{p.stl}</td>
											<td>{p.blk}</td>
											<td>{p.tov}</td>
											<td>{plusMinus(p.pm)}</td>
											<td>
												{p.fg}/{p.fga}
											</td>
											<td>
												{p.tp}/{p.tpa}
											</td>
											<td>
												{p.ft}/{p.fta}
											</td>
											<td>{pct(p.ts)}</td>
											<td>{pct(p.usg)}</td>
											<td>{pct(p.astPct)}</td>
											<td>{pct(p.orbPct)}</td>
											<td>{pct(p.drbPct)}</td>
											<td>{pct(p.stlPct)}</td>
											<td>{pct(p.blkPct)}</td>
											<td>{pct(p.tovPct)}</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					</>
				)}
			</div>
		</aside>
	);
};

export default LiveStatsDrawer;
