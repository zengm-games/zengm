/**
 * Visionneuse 2D d'un match simule par le moteur zengm2d (basket uniquement).
 *
 * Elle ne connait que le descripteur de rejeu
 * (`src/common/zengm2dReplay.basketball.ts`) : elle reconstruit le match a
 * l'identique avec le moteur, puis l'avance tick par tick via `LivePlayback`.
 * Consequences :
 *  - memoire constante (le moteur avance a la demande, pas de trajectoire) ;
 *  - aucune dependance a un worker supplementaire ni au build ;
 *  - le rendu ne lit jamais l'etat interne du moteur (spec zengm2d section 10).
 *
 * Rendu : habillage broadcast PixiJS (`pixiRenderer.ts`, chunk lazy charge
 * uniquement quand une visionneuse 2D s'ouvre) — parquet officiel NBA 2026-27
 * de l'equipe a domicile (repli : teinte aux couleurs des equipes), scoreboard
 * avec logos, banniere de commentaire. Si WebGL ou pixi est indisponible,
 * repli automatique sur le renderer Canvas.
 *
 * Le moteur et le rendu sont importes dynamiquement : ils partent dans des
 * chunks separe, charges a l'ouverture de la visionneuse.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { MutableRefObject } from "react";
import {
	DEFAULT_TRAJECTORY_DECIMATION,
	engineOptionsFromReplay,
	type Zengm2dReplayDescriptor,
} from "../../../common/zengm2dReplay.basketball.ts";
import {
	normalizeTeamTactics,
	type TeamTactics,
} from "../../../common/tactics.ts";
import type { CoachingCommand } from "../../../../zengm2d/engine/src/coaching.ts";

type Match2DProps = {
	descriptor: Zengm2dReplayDescriptor;
	/** Titres affiches dans le HUD (abbreviation des equipes). */
	homeAbbrev: string;
	awayAbbrev: string;
	/** Noms complets (region + nom) pour le scoreboard broadcast. */
	homeName?: string;
	awayName?: string;
	/** Couleurs des maillots (issues de team.colors). */
	homeColor?: string;
	awayColor?: string;
	/** Logos des equipes (imgURL) affiches dans le scoreboard. */
	homeLogo?: string;
	awayLogo?: string;
	/** Parquet officiel NBA 2026-27 de l'equipe a domicile (si connue). */
	homeCourtUrl?: string;
	homeCourtApron?: string;
	/** Masque la barre de position (le direct est pilote par le play-by-play). */
	hideScrubber?: boolean;
	/** Masque le bloc repliable d'infos techniques (console broadcast). */
	hideInfo?: boolean;
	/** Remonte l'etat du chrono/score dessine pour le bandeau DOM. */
	onLiveState?: (state: LiveFrameInfo) => void;
	paused?: boolean;
	speed?: number;
	/** Vitesse de base du rendu (multiplicateur de temps de jeu). */
	baseSpeed?: number;
	/**
	 * Tick moteur du play-by-play affiche : le rendu ne depasse jamais ce tick
	 * (une seule horloge de reference). Absent = lecture libre.
	 */
	targetTick?: number;
	/**
	 * Rythme du play-by-play mesure par la vue parente (ticks moteur par seconde
	 * murale). Indispensable en direct : sans lui, le rendu atteint le plafond du
	 * play-by-play en une ou deux images et reste fige jusqu'a l'arret suivant.
	 */
	tickPace?: number | null;
	/** Commandes de coaching du direct (temps-morts, tactiques), synchronisees avec le worker. */
	coaching?: CoachingCommand[];
	/**
	 * Accesseur vers le tick moteur affiche (curseur du rendu). La vue parente
	 * s'en sert pour horodater un temps-mort au tick reellement montre et pour
	 * planifier le prochain play en temps de jeu (jamais derive).
	 */
	tickAccessorRef?: MutableRefObject<(() => number) | null>;
	className?: string;
};

type LiveFrameInfo = {
	score: [number, number];
	gameClock: number;
	period: number;
	shotClock: number;
	possession: number | null;
	/** Joueurs sur le terrain (pid, camp 0=dom/1=ext, numero, energie 0-100). */
	players?: { pid: number; team: number; jersey: number; stamina: number }[];
};

type Renderer = {
	getFrameInfo?(): LiveFrameInfo | null;
	destroy(): void;
	setSpeed(speed: number): void;
	play(): void;
	pause(): void;
	start(): void;
	seekTick(tick: number): void;
	resize(): unknown;
	tickCursor: number;
	/** Renderer pixi uniquement (le fallback Canvas reste en lecture libre). */
	setTargetTick?(tick: number | null): void;
	/** Rythme mesure du play-by-play (les deux renderers l'implementent). */
	setPace?(pace: number | null): void;
	/** Repart la banniere du dernier evenement apres un resync de timeline. */
	resetCommentary?(): void;
};

const CANVAS_STYLE = { width: "100%", height: "auto", display: "block" };

const describeTactics = (label: string, raw?: TeamTactics): string | null => {
	if (!raw) {
		return null;
	}
	const tactics = normalizeTeamTactics(raw);
	const offense = tactics.offense!;
	const coverage = tactics.defense!.coverage!;
	const primary =
		coverage.drop! >= coverage.switch! && coverage.drop! >= coverage.ice!
			? "drop"
			: coverage.switch! >= coverage.ice!
				? "switch"
				: "ice";
	return `${label}: ${offense.activeSet ?? "adaptive"} · tempo ${offense.tempo} · ${primary}`;
};

const Match2D = ({
	descriptor,
	homeAbbrev,
	awayAbbrev,
	homeName,
	awayName,
	homeColor,
	awayColor,
	homeLogo,
	awayLogo,
	homeCourtUrl,
	homeCourtApron,
	hideScrubber = false,
	hideInfo = false,
	onLiveState,
	paused = false,
	speed = 1,
	baseSpeed = 4,
	targetTick,
	tickPace,
	coaching = [],
	tickAccessorRef,
	className,
}: Match2DProps) => {
	const canvasRef = useRef<HTMLCanvasElement | null>(null);
	const rendererRef = useRef<Renderer | null>(null);
	const simRef = useRef<any | null>(null);
	/** Source live courante (LivePlayback) : permet le resync par snapshot. */
	const sourceRef = useRef<any | null>(null);
	/** Timeline de coaching fournie au constructeur (descripteur). */
	const baseCoachingRef = useRef<CoachingCommand[]>([]);
	const appliedCoachingRef = useRef(0);
	const coachingRef = useRef<CoachingCommand[]>(coaching);
	coachingRef.current = coaching;
	const targetTickRef = useRef<number | undefined>(targetTick);
	targetTickRef.current = targetTick;
	// Rejoue localement depuis zero quand une commande arrive pour un tick deja
	// depasse par l'avance autorisee du rendu (le rejeu est deterministe).
	const [resyncKey, setResyncKey] = useState(0);
	// Meme timeline de commandes que le worker : chaque commande est posee sur
	// la simulation locale, qui l'applique au tick prevu (meme contrat moteur).
	const syncCoaching = useCallback(() => {
		const sim = simRef.current;
		if (!sim) {
			return;
		}
		const commands = coachingRef.current ?? [];
		for (let i = appliedCoachingRef.current; i < commands.length; i++) {
			const command = commands[i];
			if (command && command.tick < sim.tick) {
				// La commande devrait s'appliquer dans le passe du moteur local.
				// Rejeu depuis le dernier snapshot via la timeline complete, au
				// lieu de reconstruire tout le match (et sans rembobiner l'image).
				const timeline = [...baseCoachingRef.current, ...commands];
				const source = sourceRef.current;
				if (source?.resyncCoaching?.(timeline, command.tick)) {
					simRef.current = source.sim;
					appliedCoachingRef.current = commands.length;
					// La nouvelle timeline peut avoir renumerote les evenements :
					// la banniere repart du dernier evenement <= curseur.
					rendererRef.current?.resetCommentary?.();
					return;
				}
				setResyncKey((n) => n + 1);
				return;
			}
		}
		while (appliedCoachingRef.current < commands.length) {
			const command = commands[appliedCoachingRef.current];
			if (!command) {
				break;
			}
			sim.addCoachingCommand(command);
			appliedCoachingRef.current += 1;
		}
	}, []);
	// Tick initial (reprise de sauvegarde) : positionne le curseur avant le
	// premier rendu pour ne pas afficher une frame a tick 0 puis sauter.
	const initialTargetTickRef = useRef(targetTick);
	// Le rythme du play-by-play est lu a la creation du renderer (avant le
	// premier dessin) puis suivi par l'effet dedie : il change lentement.
	const paceRef = useRef<number | null | undefined>(tickPace);
	paceRef.current = tickPace;
	const [status, setStatus] = useState("Preparation du match 2D...");
	const [progress, setProgress] = useState(0);
	const [ready, setReady] = useState(false);
	const onLiveStateRef = useRef(onLiveState);
	onLiveStateRef.current = onLiveState;

	/** Duree totale de jeu (ticks), prolongations non comprises. */
	const regulationTicks =
		descriptor.config.periodSeconds *
		descriptor.config.numPeriods *
		descriptor.config.ticksPerSecond;

	// Construction du match (une fois par match) + boucle de rendu.
	useEffect(() => {
		let cancelled = false;
		let interval: ReturnType<typeof setInterval> | undefined;
		const canvas = canvasRef.current;
		if (!canvas) {
			return;
		}

		const start = async () => {
			const [{ MatchSimulation }, { LivePlayback }, { createPolicy }] =
				await Promise.all([
					import("../../../../zengm2d/engine/src/simulation.ts"),
					import("../../../../zengm2d/render/src/playback.ts"),
					import("../../../../zengm2d/engine/src/policy/selection.ts"),
				]);

			if (cancelled) {
				return;
			}

			// Meme politique que le worker (heuristique ou modele entraine) : sans
			// elle, la visionneuse rejouerait un autre match que le box score.
			const policy = await createPolicy(descriptor.policySelection);

			if (cancelled) {
				return;
			}

			// `LivePlayback` fait avancer le moteur a la demande du rendu : la
			// trajectoire n'est jamais materialisee (spec section 10.2). Les
			// commandes de coaching connues sont fournies des la construction
			// (option `coaching`), ce qui rend une reconstruction identique a une
			// application en cours de route.
			const replayOptions = engineOptionsFromReplay(descriptor, {
				recordTrajectory: "none",
				policy,
			});
			const extraCoaching = coachingRef.current ?? [];
			const baseCoaching = replayOptions.coaching ?? [];
			const sim = new MatchSimulation({
				...replayOptions,
				...(extraCoaching.length > 0
					? { coaching: [...baseCoaching, ...extraCoaching] }
					: {}),
			});
			simRef.current = sim;
			baseCoachingRef.current = [...baseCoaching];
			appliedCoachingRef.current = extraCoaching.length;
			const source = new LivePlayback(sim, {
				seed: descriptor.seed,
				engineVersion: descriptor.engineVersion,
				modelVersion: descriptor.modelVersion,
				policyId: descriptor.policyId,
				home: { tid: 0, abbrev: homeAbbrev, name: homeName ?? homeAbbrev },
				away: { tid: 1, abbrev: awayAbbrev, name: awayName ?? awayAbbrev },
			});
			sourceRef.current = source;

			// Noms des joueurs pour la banniere de commentaire (present dans le
			// descripteur, ~30 joueurs, aucune requete supplementaire).
			const playerNames = new Map<number, string>();
			// Etiquettes SimCast sous les jetons : « Nom, POSTE ».
			const playerLabels = new Map<number, string>();
			const SUFFIXES = new Set(["jr", "jr.", "sr", "sr.", "ii", "iii", "iv"]);
			for (const p of [
				...descriptor.home.players,
				...descriptor.away.players,
			]) {
				playerNames.set(p.pid, p.name);
				const raw = (p.name ?? "").trim();
				let last = `#${(p as { jerseyNumber?: number }).jerseyNumber ?? p.pid}`;
				if (raw) {
					const parts = raw.split(/\s+/);
					const tail = parts.at(-1) ?? raw;
					// « GG Jackson II » : le suffixe generationnel fait partie du nom,
					// sinon l'etiquette affichait « II, PG ».
					last =
						parts.length >= 2 && SUFFIXES.has(tail.toLowerCase())
							? `${parts.at(-2)} ${tail}`
							: tail;
				}
				const pos = (p as { pos?: string }).pos;
				playerLabels.set(p.pid, pos ? `${last}, ${pos}` : last);
			}

			let renderer: Renderer;
			try {
				// Rendu broadcast PixiJS (WebGL). Chunk lazy : charge uniquement ici.
				const { PixiMatchRenderer } =
					await import("../../../../zengm2d/render/src/pixiRenderer.ts");
				if (cancelled) {
					return;
				}
				renderer = (await PixiMatchRenderer.create({
					canvas: canvas as HTMLCanvasElement,
					source,
					cfg: descriptor.config,
					speed: baseSpeed,
					pace: paceRef.current ?? null,
					teams: {
						home: {
							abbrev: homeAbbrev,
							name: homeName,
							color: homeColor,
							logoUrl: homeLogo,
							courtUrl: homeCourtUrl,
							courtApron: homeCourtApron,
						},
						away: {
							abbrev: awayAbbrev,
							name: awayName,
							color: awayColor,
							logoUrl: awayLogo,
						},
					},
					playerNames,
					playerLabels,
					// Console broadcast : panneau score en bas du canvas, sans
					// banniere jaune (le bandeau DOM sous le canvas porte les
					// stats, les 3 dernieres actions et les controles).
					hudLayout: "bottom",
					commentary: false,
					hideHud: true,
				})) as unknown as Renderer;
			} catch (pixiError) {
				// Repli Canvas 2D si WebGL/pixi est indisponible (degrade gracieux).
				console.error(
					"zengm2d : rendu Pixi indisponible, repli Canvas",
					pixiError,
				);
				if (cancelled) {
					return;
				}
				const { MatchRenderer } =
					await import("../../../../zengm2d/render/src/renderer.ts");
				const canvasRenderer = new MatchRenderer({
					canvas: canvas as unknown as ConstructorParameters<
						typeof MatchRenderer
					>[0]["canvas"],
					source,
					cfg: descriptor.config,
					speed: baseSpeed,
					pace: paceRef.current ?? null,
					showHud: true,
					showTrails: true,
				});
				if (homeColor !== undefined || awayColor !== undefined) {
					canvasRenderer.colors = {
						...canvasRenderer.colors,
						...(homeColor === undefined ? {} : { home: homeColor }),
						...(awayColor === undefined ? {} : { away: awayColor }),
					};
				}
				renderer = canvasRenderer as unknown as Renderer;
			}

			rendererRef.current = renderer;
			if (tickAccessorRef) {
				tickAccessorRef.current = () =>
					Math.ceil(rendererRef.current?.tickCursor ?? 0);
			}
			const initialTick =
				resyncKey > 0 ? targetTickRef.current : initialTargetTickRef.current;
			if (initialTick !== undefined) {
				// Reprise de sauvegarde : on se place directement au tick courant
				// (sans traverser les ticks deja joues en accelere).
				if (initialTick > 0) {
					renderer.seekTick(initialTick);
				}
				renderer.setTargetTick?.(initialTick);
			}
			// Correction cle : la boucle de rendu doit etre demarree explicitement,
			// sinon le canvas reste vide (le moteur n'est jamais avance).
			renderer.start();
			setReady(true);
			setStatus("");

			interval = setInterval(() => {
				if (cancelled || !rendererRef.current) {
					return;
				}
				const { tickCursor } = rendererRef.current;
				setProgress(Math.min(1, tickCursor / regulationTicks));
				if (simRef.current?.finished) {
					rendererRef.current.pause();
					setStatus("Match termine");
					if (interval) {
						clearInterval(interval);
					}
				}
			}, 500);
		};

		start().catch((error: unknown) => {
			console.error("zengm2d : visionneuse 2D indisponible", error);
			setStatus(`Moteur 2D indisponible : ${(error as Error).message}`);
		});

		return () => {
			cancelled = true;
			if (interval) {
				clearInterval(interval);
			}
			rendererRef.current?.destroy();
			rendererRef.current = null;
			simRef.current = null;
			sourceRef.current = null;
			baseCoachingRef.current = [];
			appliedCoachingRef.current = 0;
			if (tickAccessorRef) {
				tickAccessorRef.current = null;
			}
			setReady(false);
		};
	}, [
		descriptor,
		homeAbbrev,
		awayAbbrev,
		homeName,
		awayName,
		homeColor,
		awayColor,
		homeLogo,
		awayLogo,
		homeCourtUrl,
		homeCourtApron,
		baseSpeed,
		regulationTicks,
		resyncKey,
		tickAccessorRef,
	]);

	// Nouvelles commandes de coaching (temps-mort, tactiques) : posees sur la
	// simulation locale du rendu pour rester identique au match officiel.
	useEffect(() => {
		syncCoaching();
	}, [coaching, ready, syncCoaching]);

	useEffect(() => {
		if (!ready) {
			return;
		}
		const id = window.setInterval(() => {
			const info = rendererRef.current?.getFrameInfo?.();
			if (info) {
				onLiveStateRef.current?.(info);
			}
		}, 200);
		return () => window.clearInterval(id);
	}, [ready]);

	// Pause/reprise pilotees par la vue parente (une seule horloge de reference).
	useEffect(() => {
		const renderer = rendererRef.current;
		if (!renderer || !ready) {
			return;
		}
		if (paused) {
			renderer.pause();
		} else {
			renderer.play();
		}
	}, [paused, ready]);

	// Vitesse pilotee par la vue parente.
	useEffect(() => {
		rendererRef.current?.setSpeed(baseSpeed * Math.max(1, speed));
	}, [speed, baseSpeed, ready]);

	// Rythme du play-by-play : c'est lui qui donne le tempo reel du rendu (la
	// vitesse ci-dessus ne sert qu'a la lecture libre du repli Canvas).
	useEffect(() => {
		rendererRef.current?.setPace?.(tickPace ?? null);
	}, [tickPace, ready]);

	// Horloge unique : le play-by-play pilote la position du rendu 2D.
	useEffect(() => {
		rendererRef.current?.setTargetTick?.(targetTick ?? null);
	}, [targetTick, ready]);

	// Le canvas suit la taille de son conteneur.
	useEffect(() => {
		const onResize = () => rendererRef.current?.resize();
		window.addEventListener("resize", onResize);
		onResize();
		return () => window.removeEventListener("resize", onResize);
	}, []);

	return (
		<div className={className}>
			<canvas ref={canvasRef} style={CANVAS_STYLE} />
			{status ? (
				<p className="text-body-secondary small mt-2 mb-0">{status}</p>
			) : null}
			{ready && !hideScrubber ? (
				<input
					aria-label="Position du match"
					className="form-range mt-2"
					type="range"
					min="0"
					max="1000"
					step="1"
					value={Math.round(progress * 1000)}
					onChange={(event) => {
						const fraction = Number(event.target.value) / 1000;
						setProgress(fraction);
						// Meme domaine que la progression affichee (ticks de temps
						// reglementaire) : le renderer borne de toute facon au dernier
						// tick qu'il peut rendre.
						rendererRef.current?.seekTick(
							Math.round(fraction * regulationTicks),
						);
					}}
				/>
			) : null}
			{ready && !hideInfo ? (
				// Details techniques replies par defaut : la vue live reste une
				// retransmission immersive, pas une page de diagnostic.
				<details className="small text-body-secondary mb-0 mt-1">
					<summary>Infos simulation</summary>
					{descriptor.tactics &&
					(descriptor.tactics.home || descriptor.tactics.away) ? (
						<p className="mb-0">
							Tactics —{" "}
							{[
								describeTactics(homeAbbrev, descriptor.tactics.home),
								describeTactics(awayAbbrev, descriptor.tactics.away),
							]
								.filter(Boolean)
								.join(" · ")}
						</p>
					) : null}
					<p className="mb-0">
						Moteur 2D zengm2d {descriptor.engineVersion} · politique{" "}
						{descriptor.policyId} · 1 image /{DEFAULT_TRAJECTORY_DECIMATION}{" "}
						ticks · rejeu deterministe ({descriptor.simHash.slice(0, 14)}...)
					</p>
				</details>
			) : null}
		</div>
	);
};

export default Match2D;
