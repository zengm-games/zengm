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
 * uniquement quand une visionneuse 2D s'ouvre) — parquet aux couleurs des
 * equipes, scoreboard avec logos, banniere de commentaire. Si WebGL ou pixi
 * est indisponible, repli automatique sur le renderer Canvas.
 *
 * Le moteur et le rendu sont importes dynamiquement : ils partent dans des
 * chunks separe, charges a l'ouverture de la visionneuse.
 */
import { useEffect, useRef, useState } from "react";
import {
	DEFAULT_TRAJECTORY_DECIMATION,
	engineOptionsFromReplay,
	type Zengm2dReplayDescriptor,
} from "../../../common/zengm2dReplay.basketball.ts";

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
	className?: string;
};

type Renderer = {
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
};

const CANVAS_STYLE = { width: "100%", height: "auto", display: "block" };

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
	paused = false,
	speed = 1,
	baseSpeed = 4,
	targetTick,
	tickPace,
	className,
}: Match2DProps) => {
	const canvasRef = useRef<HTMLCanvasElement | null>(null);
	const rendererRef = useRef<Renderer | null>(null);
	// Le rythme du play-by-play est lu a la creation du renderer (avant le
	// premier dessin) puis suivi par l'effet dedie : il change lentement.
	const paceRef = useRef<number | null | undefined>(tickPace);
	paceRef.current = tickPace;
	const [status, setStatus] = useState("Preparation du match 2D...");
	const [progress, setProgress] = useState(0);
	const [ready, setReady] = useState(false);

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
			// trajectoire n'est jamais materialisee (spec section 10.2).
			const sim = new MatchSimulation(
				engineOptionsFromReplay(descriptor, {
					recordTrajectory: "none",
					policy,
				}),
			);
			const source = new LivePlayback(sim, {
				seed: descriptor.seed,
				engineVersion: descriptor.engineVersion,
				modelVersion: descriptor.modelVersion,
				policyId: descriptor.policyId,
				home: { tid: 0, abbrev: homeAbbrev, name: homeName ?? homeAbbrev },
				away: { tid: 1, abbrev: awayAbbrev, name: awayName ?? awayAbbrev },
			});

			// Noms des joueurs pour la banniere de commentaire (present dans le
			// descripteur, ~30 joueurs, aucune requete supplementaire).
			const playerNames = new Map<number, string>();
			for (const p of [
				...descriptor.home.players,
				...descriptor.away.players,
			]) {
				playerNames.set(p.pid, p.name);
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
						},
						away: {
							abbrev: awayAbbrev,
							name: awayName,
							color: awayColor,
							logoUrl: awayLogo,
						},
					},
					playerNames,
				})) as unknown as Renderer;
			} catch {
				// Repli Canvas 2D si WebGL/pixi est indisponible (degrade gracieux).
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
				if (sim.finished) {
					rendererRef.current.pause();
					setStatus("Match termine");
					if (interval) {
						clearInterval(interval);
					}
				}
			}, 500);
		};

		start().catch((error: unknown) => {
			setStatus(`Moteur 2D indisponible : ${(error as Error).message}`);
		});

		return () => {
			cancelled = true;
			if (interval) {
				clearInterval(interval);
			}
			rendererRef.current?.destroy();
			rendererRef.current = null;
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
		baseSpeed,
		regulationTicks,
	]);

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
			{ready ? (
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
			{ready ? (
				<p className="text-body-secondary small mb-0">
					Moteur 2D zengm2d {descriptor.engineVersion} · politique{" "}
					{descriptor.policyId} · 1 image /{DEFAULT_TRAJECTORY_DECIMATION} ticks
					· rejeu deterministe ({descriptor.simHash.slice(0, 14)}...)
				</p>
			) : null}
		</div>
	);
};

export default Match2D;
