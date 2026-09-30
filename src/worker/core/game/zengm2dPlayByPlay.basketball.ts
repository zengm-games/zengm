/**
 * Traduction du flux d'evenements du moteur 2D (zengm2d) vers le play-by-play
 * natif de ZenGM, pour le basket.
 *
 * Le moteur natif utilise deux canaux distincts, que l'on reproduit :
 *  - `stat` : la verite des statistiques. L'UI les applique directement au box
 *    score affiche (joueur + equipe, plus les points par periode et le +/-).
 *    Le traducteur emet donc TOUS les deltas, puis une reconciliation finale
 *    aligne exactement le box score live sur celui produit par le moteur 2D ;
 *  - evenements semantiques : ils ne servent qu'au TEXTE (plus les effets de
 *    bord que l'UI gere : `sub` -> joueurs sur le terrain, `injury`, periodes).
 *
 * Comparer avec `GameSim.basketball/PlayByPlayLogger.ts` (sens de reference).
 */
import type { MatchEvent } from "../../../../zengm2d/engine/src/events.ts";
import type { SportConfig } from "../../../../zengm2d/engine/src/sportConfig.ts";
import type { MatchResult } from "../../../../zengm2d/engine/src/types.ts";
import type { TeamNum } from "../../../common/types.ts";
import type { PlayByPlayEventOutput } from "../GameSim.basketball/PlayByPlayLogger.ts";
import type { PlayByPlayEvent } from "../GameSim/PlayByPlayLoggerBase.ts";

type Play = PlayByPlayEvent<PlayByPlayEventOutput>;

/** Suffixe ZenGM correspondant a un type de tir du moteur. */
const shotSuffix = (
	shotType: unknown,
): "AtRim" | "LowPost" | "MidRange" | "Tp" => {
	switch (shotType) {
		case "lowPost":
			return "LowPost";
		case "midRange":
			return "MidRange";
		case "threePointer":
			return "Tp";
		default:
			// atRim, putBack et tipIn sont tous pres du cercle.
			return "AtRim";
	}
};

/** Statistiques comptees par le canal `stat` (memes cles que l'UI). */
const STAT_KEYS = [
	"min",
	"fg",
	"fga",
	"tp",
	"tpa",
	"ft",
	"fta",
	"orb",
	"drb",
	"ast",
	"tov",
	"stl",
	"blk",
	"ba",
	"pf",
	"pts",
] as const;

type StatKey = (typeof STAT_KEYS)[number];

/** Cumul des stats deja emises, par joueur (pour la reconciliation). */
type Emitted = Record<number, Partial<Record<StatKey, number>>>;

/**
 * Construit le play-by-play natif a partir du resultat du moteur 2D.
 *
 * Garantie : apres application des evenements `stat` par l'UI, le box score
 * affiche est identique a `result.boxScore` (test dedie).
 */
export const buildPlayByPlay = (
	result: MatchResult,
	config: SportConfig,
): Play[] => {
	const numPeriods = Math.max(
		1,
		result.scoreByPeriod.length - result.overtimes,
	);
	const plays: any[] = [
		{ type: "init", boxScore: { teams: result.boxScore.teams } },
	];

	const teamOf = new Map<number, TeamNum>();
	const emitted: Emitted = {};
	for (const [side, t] of result.boxScore.teams.entries()) {
		for (const p of t.players) {
			teamOf.set(p.pid, side as TeamNum);
			emitted[p.pid] = {};
		}
	}

	const stat = (pid: number | undefined, s: StatKey, amt = 1): void => {
		if (pid === undefined || amt === 0) {
			return;
		}
		const t = teamOf.get(pid);
		if (t === undefined) {
			return;
		}
		plays.push({ type: "stat", t, pid, s, amt });
		const row = emitted[pid] ?? (emitted[pid] = {});
		row[s] = (row[s] ?? 0) + amt;
	};

	// Tick moteur du prochain play textuel : la visionneuse 2D s'en sert pour
	// aligner son horloge sur le play-by-play (une seule source de verite).
	let currentTick = 0;
	const play = (entry: Record<string, any>): void => {
		plays.push({ tick: currentTick, ...entry });
	};

	// Suivi du temps de jeu : le canal `min` doit alimenter le box score live.
	const onCourt = new Map<number, boolean>();
	const lastTick = new Map<number, number>();
	for (const pid of teamOf.keys()) {
		onCourt.set(pid, false);
		lastTick.set(pid, 0);
	}

	const flushMinutes = (tick: number): void => {
		for (const [pid, on] of onCourt) {
			const previous = lastTick.get(pid) ?? 0;
			lastTick.set(pid, tick);
			if (!on) {
				continue;
			}
			const minutes = (tick - previous) / config.ticksPerSecond / 60;
			if (minutes > 0) {
				stat(pid, "min", minutes);
			}
		}
	};

	// Titulaires : `gs` marque les joueurs sur le terrain dans l'UI (indispensable
	// au +/- et au filtrage des joueurs n'ayant pas joue).
	for (const [side, t] of result.boxScore.teams.entries()) {
		for (const p of t.players) {
			if (p.startedGame) {
				// `gs` marque le joueur comme "sur le terrain" dans l UI : emis hors
				// reconciliation (le box score stocke startedGame).
				plays.push({ type: "stat", t: side, pid: p.pid, s: "gs", amt: 1 });
				onCourt.set(p.pid, true);
			}
		}
		void side;
	}

	const foulsPerPid = new Map<number, number>();
	const teamFouls = new Map<string, number>();
	const lastShotType = new Map<number, unknown>();
	const foulKey = (t: TeamNum, period: number): string => `${t}:${period}`;

	for (let i = 0; i < result.events.length; i++) {
		const event = result.events[i] as MatchEvent;
		currentTick = event.tick;
		const clock = Math.max(0, Math.round(event.clock));
		const team = event.team ?? 0;
		const pid = event.playerId;
		const shotType = (event.data as any)?.shotType;

		switch (event.type) {
			case "PERIOD_START":
			case "OVERTIME_START": {
				flushMinutes(event.tick);
				// La periode 1 n'est jamais annoncee par un evenement : l'UI cree
				// deja la premiere ligne du tableau des periodes sur `init`
				// (comportement identique au moteur natif).
				if (event.type === "OVERTIME_START" || event.period > numPeriods) {
					play({ type: "overtime", clock, period: event.period });
				} else if (event.period > 1) {
					play({ type: "period", clock, period: event.period });
				}
				break;
			}

			case "SHOT": {
				if (pid !== undefined && shotType !== undefined) {
					lastShotType.set(pid, shotType);
				}
				const suffix = shotSuffix(shotType);
				if (suffix === "Tp") {
					play({
						type: "fgaTp",
						t: team,
						pid: pid as number,
						clock,
						desperation: false,
					});
				} else if (suffix === "AtRim" && shotType === "putBack") {
					play({ type: "fgaPutBack", t: team, pid: pid as number, clock });
				} else {
					play({ type: `fga${suffix}`, t: team, pid: pid as number, clock });
				}
				break;
			}

			case "MAKE": {
				if (pid === undefined) {
					break;
				}
				if (shotType === "ft") {
					stat(pid, "ft");
					stat(pid, "pts");
					play({ type: "ft", t: team, pid, clock });
					break;
				}

				const value = (event.data as any)?.value === 3 ? 3 : 2;
				const assister = (event.data as any)?.assistedBy as number | undefined;
				const defenderId = (event.data as any)?.defenderId as
					| number
					| undefined;
				const next = result.events[i + 1];
				const fouldAfter =
					next?.type === "FOUL" && (next.data as any)?.shooting === true
						? (next.playerId as number | undefined)
						: undefined;
				const suffix = shotSuffix(shotType);

				stat(pid, "fga");
				stat(pid, "fg");
				stat(pid, "pts", value);
				if (value === 3) {
					stat(pid, "tp");
				}
				if (assister !== undefined) {
					stat(assister, "ast");
				}

				const andOne = fouldAfter !== undefined ? "AndOne" : "";
				if (shotType === "putBack" || shotType === "tipIn") {
					play({
						type: `${shotType === "putBack" ? "fgPutBack" : "fgTipIn"}${andOne}`,
						t: team,
						pid,
						clock,
						pidFoul: fouldAfter,
					} as Play);
				} else if (suffix === "Tp") {
					play({
						type: `tp${andOne}`,
						t: team,
						pid,
						pidAst: assister,
						pidFoul: fouldAfter,
						clock,
					} as Play);
				} else if (suffix === "AtRim") {
					// Le texte natif de fgAtRim nomme le defenseur : sans lui, on se
					// limite aux statistiques (deja emises ci-dessus).
					if (defenderId !== undefined) {
						play({
							type: `fgAtRim${andOne}`,
							t: team,
							pid,
							pidDefense: defenderId,
							pidAst: assister,
							pidFoul: fouldAfter,
							clock,
						} as Play);
					}
				} else {
					play({
						type: `fg${suffix}${andOne}`,
						t: team,
						pid,
						pidAst: assister,
						pidFoul: fouldAfter,
						clock,
					} as Play);
				}
				break;
			}

			case "MISS": {
				if (pid === undefined) {
					break;
				}
				const fouled = (event.data as any)?.fouled === true;
				if (shotType === "ft") {
					stat(pid, "fta");
					play({ type: "missFt", t: team, pid, clock });
					break;
				}
				// Un tir manque avec faute ne compte pas comme tentative (convention NBA),
				// exactement comme le moteur natif.
				if (!fouled) {
					stat(pid, "fga");
					if (shotType === "threePointer") {
						stat(pid, "tpa");
					}
				}
				const suffix = shotSuffix(shotType);
				const type =
					suffix === "Tp"
						? "missTp"
						: suffix === "AtRim"
							? shotType === "putBack" || shotType === "tipIn"
								? "missTipIn"
								: "missAtRim"
							: `miss${suffix}`;
				play({ type, t: team, pid, clock } as Play);
				break;
			}

			case "BLOCK": {
				// Le contreur est le joueur de l'evenement, le tireur contre est la cible.
				if (pid !== undefined) {
					stat(pid, "blk");
				}
				const shooter = event.targetId;
				if (shooter !== undefined) {
					stat(shooter, "ba");
					const suffix = shotSuffix(lastShotType.get(shooter));
					play({ type: `blk${suffix}`, t: team, pid, clock } as Play);
				}
				break;
			}

			case "REBOUND": {
				if (pid === undefined) {
					break;
				}
				const offensive = (event.data as any)?.offensive === true;
				if (offensive) {
					stat(pid, "orb");
					play({ type: "orb", t: team, pid, clock });
				} else {
					stat(pid, "drb");
					play({ type: "drb", t: team, pid, clock });
				}
				break;
			}

			case "STEAL": {
				if (pid !== undefined) {
					stat(pid, "stl");
				}
				const victim = event.targetId;
				if (victim !== undefined) {
					stat(victim, "tov");
					play({
						type: "stl",
						t: team,
						pid,
						pidTov: victim,
						outOfBounds: false,
						clock,
					} as Play);
				}
				break;
			}

			case "TURNOVER": {
				if (pid !== undefined) {
					stat(pid, "tov");
					play({
						type: "tov",
						t: team,
						pid,
						outOfBounds: false,
						clock,
					});
				}
				break;
			}

			case "FOUL": {
				if (pid === undefined) {
					break;
				}
				const kind = String((event.data as any)?.kind ?? "personal");
				const onPlayerId = (event.data as any)?.onPlayerId as
					| number
					| undefined;
				const previousFouls = foulsPerPid.get(pid) ?? 0;
				stat(pid, "pf");
				foulsPerPid.set(pid, previousFouls + 1);

				const key = foulKey(team, event.period);
				const before = teamFouls.get(key) ?? 0;
				const bonus = before + 1 >= config.teamFoulsForPenalty;
				teamFouls.set(key, before + 1);

				if (kind === "shooting") {
					const suffix = shotSuffix(lastShotType.get(onPlayerId ?? -1));
					play({
						type: suffix === "Tp" ? "pfTP" : "pfFG",
						t: team,
						pid,
						pidShooting: onPlayerId as number,
						clock,
					} as Play);
				} else if (bonus) {
					play({
						type: "pfBonus",
						t: team,
						pid,
						pidShooting: onPlayerId ?? pid,
						clock,
					} as Play);
				} else {
					play({ type: "pfNonShooting", t: team, pid, clock });
				}

				if (previousFouls + 1 >= config.foulOutLimit) {
					play({ type: "foulOut", t: team, pid, clock });
				}
				break;
			}

			case "INJURY": {
				if (pid !== undefined) {
					onCourt.set(pid, false);
					play({ type: "injury", t: team, pid, clock });
				}
				break;
			}

			case "SUBSTITUTION": {
				const outId = (event.data as any)?.outId as number | undefined;
				const inId = (event.data as any)?.inId as number | undefined;
				if (outId !== undefined && inId !== undefined) {
					flushMinutes(event.tick);
					onCourt.set(outId, false);
					onCourt.set(inId, true);
					play({ type: "sub", t: team, pids: [inId], pidsOff: [outId], clock });
				}
				break;
			}

			case "FINAL": {
				flushMinutes(event.tick);
				play({ type: "gameOver" });
				break;
			}

			default: {
				break;
			}
		}
	}

	// Reconciliation : le box score du moteur 2D fait autorite. On aligne
	// exactement les compteurs `stat` sur celui-ci (les ecarts eventuels sont
	// corriges par un ajustement unique, de sorte que l'UI reste synchrone).
	for (const t of result.boxScore.teams) {
		const side = teamOf.get(t.players[0]?.pid ?? -1);
		if (side === undefined) {
			continue;
		}
		for (const p of t.players) {
			const row = emitted[p.pid] ?? {};
			for (const key of STAT_KEYS) {
				// `ba` (contres subis) n'existe pas dans le box score du moteur :
				// il est deduit des evenements BLOCK, donc jamais reconcilie.
				if (key === "ba") {
					continue;
				}
				const expected =
					typeof (p as any)[key] === "number" ? (p as any)[key] : 0;
				const delta = expected - (row[key] ?? 0);
				if (Math.abs(delta) > 1e-9) {
					plays.push({ type: "stat", t: side, pid: p.pid, s: key, amt: delta });
				}
			}
		}
	}

	return plays as Play[];
};

export default buildPlayByPlay;
