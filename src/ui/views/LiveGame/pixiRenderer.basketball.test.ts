import { beforeEach, describe, expect, test, vi } from "vitest";

/**
 * Tests headless du renderer broadcast PixiJS : la vue est injectee et le
 * module pixi.js est mocke (objets universels chainables) — aucune WebGL.
 * Le chemin reel (WebGL) est couvert par verify-pixi.mjs sur la demo.
 */
vi.mock("pixi.js", () => {
	const makeUniversal = (): any => {
		// any requis : le proxy est recursif par nature (chaque acces renvoie
		// un universel du meme type).
		const target = function () {} as unknown as Record<PropertyKey, unknown>;
		const proxy: any = new Proxy(target, {
			get(t, prop) {
				if (prop === Symbol.toPrimitive) {
					return () => 0;
				}
				if (prop === "then") {
					// jamais thenable : un await sur un objet pixi moque ne pend pas
					return undefined;
				}
				if (prop === Symbol.iterator) {
					return function* () {};
				}
				if (prop in t) {
					const value = t[prop];
					return typeof value === "function" ? value.bind(t) : value;
				}
				// Propriete inconnue : universel appelable frais, chainable dans les
				// deux sens (obj.position.set(...) et gfx.circle(...).fill(...)).
				return makeUniversal();
			},
			construct() {
				return makeUniversal();
			},
			apply() {
				return makeUniversal();
			},
		});
		return proxy;
	};
	return {
		Application: makeUniversal(),
		Assets: { load: () => Promise.resolve(null) },
		Container: makeUniversal(),
		Graphics: makeUniversal(),
		Sprite: makeUniversal(),
		Text: makeUniversal(),
		TextStyle: makeUniversal(),
		Texture: makeUniversal(),
	};
});

import {
	commentaryLabel,
	periodLabelEn,
	type PlayerNames,
} from "../../../../zengm2d/render/src/commentary.ts";
import {
	PixiMatchRenderer,
	type BroadcastView,
	type TeamDisplay,
} from "../../../../zengm2d/render/src/pixiRenderer.ts";
import type { MatchEvent } from "../../../../zengm2d/engine/src/events.ts";
import type {
	TrajectoryFrame,
	TrajectoryPlayer,
} from "../../../../zengm2d/engine/src/types.ts";
import type { PlaybackSource } from "../../../../zengm2d/render/src/playback.ts";
import type { SportConfig } from "../../../../zengm2d/engine/src/sportConfig.ts";

// ---------------------------------------------------------------- fixtures

const names: PlayerNames = new Map([
	[1, "LeBron James"],
	[2, "Steve Nash"],
]);

const event = (overrides: Partial<MatchEvent>): MatchEvent => ({
	schema: "zengm2d.events.v1",
	seq: 1,
	tick: 100,
	clock: 480,
	period: 1,
	type: "MAKE",
	team: 0,
	playerId: 1,
	...overrides,
});

/** Les deux interieurs du meme camp : l'un sort au tick 900, l'autre entre. */
const sortant: TrajectoryPlayer = {
	pid: 2,
	team: 1,
	x: 20,
	y: 10,
	vx: 0,
	vy: 0,
	jersey: 13,
	state: "court",
	stamina: 100,
};
const entrant: TrajectoryPlayer = {
	pid: 3,
	team: 1,
	x: 20,
	y: 10,
	vx: 0,
	vy: 0,
	jersey: 33,
	state: "court",
	stamina: 100,
};

const frameAt = (tick: number): TrajectoryFrame => ({
	tick,
	gameClock: Math.max(0, 720 - tick / 60),
	period: 1,
	score: [tick >= 600 ? 2 : 0, 0],
	possession: 0,
	shotClock: 14,
	clockFrozen: false,
	players: [
		{
			pid: 1,
			team: 0,
			x: 5 + tick / 600,
			y: 5,
			vx: 0,
			vy: 0,
			jersey: 23,
			state: "court",
			stamina: 100,
		},
		// A partir du tick 900, le pid 2 est sorti et le pid 3 est entre :
		// c'est la substitution que le rendu doit suivre.
		...(tick >= 900 ? [entrant] : [sortant]),
	],
	ball: { x: 5, y: 5, z: tick >= 600 ? 3 : 0, holderId: 1 },
});

const makeSource = (events: MatchEvent[], maxTick = 1200): PlaybackSource => ({
	kind: "live",
	meta: {
		seed: "test",
		engineVersion: "test",
		modelVersion: "test",
		policyId: "test",
		home: { tid: 0, abbrev: "HOM", name: "Home Team" },
		away: { tid: 1, abbrev: "AWY", name: "Away Team" },
	},
	events,
	maxTick,
	seekMaxTick: maxTick,
	finished: false,
	frameAtTick: (tick) => frameAt(tick),
	sampleAt: (tick) => frameAt(tick),
	advanceTo: () => {},
	eventsUpTo: (tick) => events.filter((e) => e.tick <= tick),
});

const cfg = { ticksPerSecond: 60 } as SportConfig;

const makeStubView = (): BroadcastView & {
	hudSpies: {
		update: ReturnType<typeof vi.fn>;
		setCommentary: ReturnType<typeof vi.fn>;
		setSituation: ReturnType<typeof vi.fn>;
	};
} => {
	const transform = { scale: 20, offsetX: 10, offsetY: 5 };
	const hudSpies = {
		update: vi.fn(),
		setCommentary: vi.fn(),
		setSituation: vi.fn(),
	};
	const view = {
		width: 960,
		height: 530,
		get scale() {
			return transform.scale;
		},
		toX: (meters: number) => transform.offsetX + meters * transform.scale,
		toY: (meters: number) => transform.offsetY + meters * transform.scale,
		setTransform(
			newWidth: number,
			newHeight: number,
			newScale: number,
			newOffsetX: number,
			newOffsetY: number,
		) {
			view.width = newWidth;
			view.height = newHeight;
			transform.scale = newScale;
			transform.offsetX = newOffsetX;
			transform.offsetY = newOffsetY;
		},
		anchors: [] as any[],
		playersLayer: {
			addChild: (child: any) => void view.anchors.push(child),
			removeChildren: () => [],
		},
		shadowLayer: { addChild: () => {} },
		ballLayer: { addChild: () => {}, removeChildren: () => [] },
		floorLayer: {
			position: { set: () => {} },
			addChild: () => {},
			removeChildren: () => [],
		},
		hudLayer: { addChild: () => {}, removeChildren: () => [] },
		app: {
			renderer: { resize: () => {} },
			ticker: {
				add: () => {},
				remove: () => {},
				FPS: 60,
			},
		},
		hud: hudSpies,
		destroy: vi.fn(),
	};
	return Object.assign(view, { hudSpies }) as unknown as BroadcastView & {
		hudSpies: {
			update: ReturnType<typeof vi.fn>;
			setCommentary: ReturnType<typeof vi.fn>;
			setSituation: ReturnType<typeof vi.fn>;
		};
	};
};

const teams: { home: TeamDisplay; away: TeamDisplay } = {
	home: { abbrev: "IST", name: "F. Istanbul", color: "#ffcc00" },
	away: { abbrev: "BAR", name: "Barcelona", color: "#0a2a66" },
};

const setup = async (
	events: MatchEvent[] = [],
	options: { pace?: number | null; maxTick?: number } = {},
) => {
	const view = makeStubView();
	const source = makeSource(events, options.maxTick);
	const renderer = await PixiMatchRenderer.create({
		// Environnement node : le canvas n'est utilise que si la vue n'est pas
		// injectee (createBroadcastView). Un stub suffit ici.
		canvas: { clientWidth: 960 } as unknown as HTMLCanvasElement,
		source,
		cfg,
		speed: 1,
		pace: options.pace ?? null,
		teams,
		playerNames: names,
		view,
	});
	return { view, source, renderer };
};

beforeEach(() => {
	vi.clearAllMocks();
});

// ------------------------------------------------------------- libelles pur

describe("commentaryLabel", () => {
	test("MAKE : panier a 2 et 3 points, lancer franc", () => {
		expect(
			commentaryLabel(event({ type: "MAKE", data: { value: 2 } }), names),
		).toBe("LEBRON JAMES MAKES THE SHOT");
		expect(
			commentaryLabel(event({ type: "MAKE", data: { value: 3 } }), names),
		).toBe("LEBRON JAMES MAKES THE 3PT SHOT");
		expect(
			commentaryLabel(event({ type: "MAKE", data: { shotType: "ft" } }), names),
		).toBe("LEBRON JAMES MAKES THE FREE THROW");
	});

	test("evenements defensifs et fautes", () => {
		expect(commentaryLabel(event({ type: "BLOCK" }), names)).toBe(
			"LEBRON JAMES BLOCKS THE SHOT",
		);
		expect(commentaryLabel(event({ type: "STEAL", playerId: 2 }), names)).toBe(
			"STEVE NASH STEALS THE BALL",
		);
		expect(
			commentaryLabel(
				event({ type: "FOUL", data: { kind: "shooting" } }),
				names,
			),
		).toBe("FOUL (shooting) ON LEBRON JAMES");
	});

	test("joueur inconnu : fallback sur le pid", () => {
		expect(commentaryLabel(event({ playerId: 42 }), names)).toBe(
			"#42 MAKES THE SHOT",
		);
	});

	test("evenements de detail : chaine vide (pas de spam de banniere)", () => {
		expect(commentaryLabel(event({ type: "PASS" }), names)).toBe("");
		expect(commentaryLabel(event({ type: "DRIBBLE_MOVE" }), names)).toBe("");
		expect(commentaryLabel(event({ type: "SCREEN_SET" }), names)).toBe("");
	});

	test("phases de jeu", () => {
		expect(
			commentaryLabel(
				event({ type: "PERIOD_START", data: { period: 3 } }),
				names,
			),
		).toBe("START OF Q3");
		expect(commentaryLabel(event({ type: "OVERTIME_START" }), names)).toBe(
			"START OF OVERTIME",
		);
		expect(commentaryLabel(event({ type: "FINAL" }), names)).toBe("FINAL");
	});

	test("periodLabelEn", () => {
		expect(periodLabelEn(1)).toBe("Q1");
		expect(periodLabelEn(4)).toBe("Q4");
		expect(periodLabelEn(5)).toBe("OT1");
		expect(periodLabelEn(7)).toBe("OT3");
	});
});

// ------------------------------------------------- cycle de vie du renderer

describe("PixiMatchRenderer (vue injectee)", () => {
	test("update() avance le curseur, dessine la frame et alimente le HUD", async () => {
		const { view, renderer } = await setup([event({})]);
		renderer.start();
		renderer.update(1000); // 1 s * 1x * 60 tps = 60 ticks
		expect(renderer.tickCursor).toBe(60);
		expect(view.hudSpies.update).toHaveBeenCalledTimes(1);
		expect(view.hudSpies.update.mock.calls[0]?.[0].tick).toBe(60);
		// L'evenement est pose au tick 100, pas encore atteint au tick 60.
		expect(view.hudSpies.setCommentary).not.toHaveBeenCalled();
		renderer.destroy();
	});

	test("continuite : un saut moteur est lisse au lieu d'etre affiche en une image", async () => {
		const base = makeSource([]);
		const jumpSource: PlaybackSource = {
			...base,
			maxTick: 800,
			seekMaxTick: 800,
			frameAtTick: (tick) => {
				const f = frameAt(tick);
				const x = tick < 600 ? 5 : 13;
				return {
					...f,
					players: f.players.map((p) => (p.pid === 1 ? { ...p, x } : p)),
				};
			},
			sampleAt: (tick) => {
				const f = frameAt(tick);
				const x = tick < 600 ? 5 : 13;
				return {
					...f,
					players: f.players.map((p) => (p.pid === 1 ? { ...p, x } : p)),
				};
			},
		};
		const view = makeStubView();
		const renderer = await PixiMatchRenderer.create({
			canvas: { clientWidth: 960 } as unknown as HTMLCanvasElement,
			source: jumpSource,
			cfg,
			speed: 1,
			pace: 240,
			teams,
			view,
			playerNames: names,
		});
		renderer.start();
		let previous: { x: number; y: number } | null = null;
		let maxStep = 0;
		for (let i = 0; i < 180; i++) {
			const target = Math.min(700, i * 4);
			renderer.setTargetTick(target);
			renderer.update(1000 / 60);
			const current = renderer.getVisualPositions().get(1);
			if (previous && current) {
				maxStep = Math.max(
					maxStep,
					Math.hypot(current.x - previous.x, current.y - previous.y),
				);
			}
			if (current) {
				previous = { ...current };
			}
		}
		expect(maxStep).toBeLessThan(0.8);
		expect(renderer.getVisualPositions().get(1)?.x).toBeGreaterThan(12);
		renderer.destroy();
	});

	test("debut de periode : la pastille de situation ne double pas le quart-temps du chrono", async () => {
		const { view, renderer } = await setup([
			event({
				tick: 30,
				clock: 720,
				period: 2,
				type: "PERIOD_START",
				data: { period: 2 },
			}),
		]);
		renderer.start();
		renderer.update(1000);
		expect(view.hudSpies.setSituation).not.toHaveBeenCalledWith("Q2");
		renderer.destroy();
	});

	test("substitution : l'entrant est construit, le sortant masque — pas fige sur le parquet", async () => {
		// Defaut trouve en capturant le quatrieme quart-temps : les sprites
		// etaient construits une seule fois, sur la premiere frame. Sortants
		// restent peints figes en pleine foulee, entrants jamais dessines.
		const { view, renderer } = await setup([event({})]);
		const anchors = (view as unknown as { anchors: any[] }).anchors;
		renderer.start();
		renderer.seekTick(600); // pid 1 (domicile) et pid 2 (exterieur)
		expect(anchors.length).toBe(2);
		const sortant = anchors[1];
		renderer.seekTick(1200); // pid 2 sorti, pid 3 entre
		expect(anchors.length).toBe(3);
		expect(sortant.visible).toBe(false);
		expect(anchors[0].visible).toBe(true);
		expect(anchors[2].visible).toBe(true);
		renderer.destroy();
	});

	test("la banniere suit les evenements du moteur (nom du joueur, horodatage)", async () => {
		const { view, renderer } = await setup([event({ tick: 30, clock: 690 })]);
		renderer.start();
		renderer.update(1000); // tick 60 > 30 : l'evenement est consomme
		expect(view.hudSpies.setCommentary).toHaveBeenCalled();
		const banner = view.hudSpies.setCommentary.mock.calls.at(-1)?.[0] as string;
		expect(banner).toContain("LEBRON JAMES MAKES THE SHOT");
		expect(banner.startsWith("Q1")).toBe(true);
		renderer.destroy();
	});

	test("pause : update() est un no-op, seekTick() dessine quand meme", async () => {
		const { view, renderer } = await setup([event({ tick: 30 })]);
		renderer.start();
		renderer.pause();
		renderer.update(1000);
		expect(renderer.tickCursor).toBe(0);
		expect(view.hudSpies.update).not.toHaveBeenCalled();

		renderer.seekTick(600); // seek a tick 600, meme en pause
		expect(renderer.tickCursor).toBe(600);
		expect(view.hudSpies.update).toHaveBeenCalledTimes(1);
		renderer.destroy();
	});

	test("seekTick : la banniere se resynchronise avec le point du match", async () => {
		const events = [
			event({ seq: 1, tick: 30, type: "MAKE", data: { value: 2 } }),
			event({ seq: 2, tick: 900, type: "STEAL", playerId: 2 }),
		];
		const { view, renderer } = await setup(events);
		renderer.start();
		renderer.update(20000); // jusqu'au bout : banniere = interception
		const last = view.hudSpies.setCommentary.mock.calls.at(-1)?.[0] as string;
		expect(last).toContain("STEVE NASH STEALS THE BALL");

		renderer.seekTick(100); // retour au debut du match
		const banner = view.hudSpies.setCommentary.mock.calls.at(-1)?.[0] as string;
		expect(banner).toContain("LEBRON JAMES MAKES THE SHOT");
		renderer.destroy();
	});

	test("destroy() neutralise update() sans exception", async () => {
		const { renderer } = await setup();
		renderer.start();
		renderer.destroy();
		const cursor = renderer.tickCursor;
		renderer.update(1000); // no-op, pas d'exception
		expect(renderer.tickCursor).toBe(cursor);
	});

	test("setSpeed borne la vitesse entre 0.25 et 16", async () => {
		const { renderer } = await setup();
		renderer.setSpeed(100);
		renderer.start();
		renderer.update(1000);
		expect(renderer.tickCursor).toBeLessThanOrEqual(16 * 60 + 1);
		renderer.destroy();
	});

	// --------------------------------------- rythme du play-by-play (direct)

	test("avec un rythme mesure, le rendu suit le play-by-play (plus de gel)", async () => {
		// 240 ticks moteur par seconde murale : le rythme mesure du play-by-play
		// en direct (contre 4 x 60 = 2400 si on le calait sur la vitesse).
		const { renderer } = await setup([], { pace: 240 });
		renderer.start();
		renderer.setTargetTick(0);

		let pbpTick = 0;
		for (let frame = 0; frame < 60; frame++) {
			pbpTick += 4;
			renderer.setTargetTick(pbpTick);
			renderer.update(1000 / 60);
		}

		const sync = renderer.getSyncInfo();
		expect(sync.pace).toBe(240);
		expect(sync.tick).toBeGreaterThan(200);
		expect(sync.leadTicks).toBeLessThan(6 * 60 + 1);
		renderer.destroy();
	});

	test("un arret long du play-by-play n'immobilise pas le rendu", async () => {
		const { view, renderer } = await setup([], { pace: 240 });
		renderer.start();
		renderer.setTargetTick(0);
		let pbpTick = 0;
		for (let frame = 0; frame < 60; frame++) {
			pbpTick += 4;
			renderer.setTargetTick(pbpTick);
			renderer.update(1000 / 60);
		}
		const before = renderer.tickCursor;

		// Temps mort : le play-by-play ne fournit plus d'arret pendant 4 s.
		const deltas: number[] = [];
		let previous = before;
		for (let frame = 0; frame < 240; frame++) {
			renderer.update(1000 / 60);
			deltas.push(renderer.tickCursor - previous);
			previous = renderer.tickCursor;
		}

		// Le rendu continue d'avancer a chaque image : c'est le defaut corrige
		// (joueurs figes entre les arrets du play-by-play).
		expect(renderer.tickCursor).toBeGreaterThan(before + 300);
		expect(deltas.every((delta) => delta >= 0)).toBe(true);
		expect(deltas.filter((delta) => delta === 0).length).toBeLessThanOrEqual(
			16,
		);
		expect(renderer.getSyncInfo().pinnedMs).toBeGreaterThan(0);
		// Le HUD est alimente a chaque image, donc le score/chrono vivent aussi.
		expect(view.hudSpies.update.mock.calls.length).toBeGreaterThan(290);
		renderer.destroy();
	});

	test("setPace(null) retablit la lecture libre calee sur la vitesse", async () => {
		const { renderer } = await setup([], { pace: 240 });
		renderer.start();
		expect(renderer.getSyncInfo().pace).toBe(240);

		renderer.setPace(null);
		renderer.update(1000);
		expect(renderer.tickCursor).toBe(60);
		renderer.destroy();
	});

	test("un saut du play-by-play resynchronise le rendu (seek)", async () => {
		const events = [
			event({ seq: 1, tick: 30, type: "MAKE", data: { value: 2 } }),
			event({ seq: 2, tick: 3600, type: "STEAL", playerId: 2 }),
		];
		const { view, renderer } = await setup(events, {
			pace: 240,
			maxTick: 4000,
		});
		renderer.start();
		renderer.setTargetTick(30);
		renderer.update(200); // 200 ms a 240 ticks/s : l'arret du tick 30 est passe
		const banner = view.hudSpies.setCommentary.mock.calls.at(-1)?.[0] as string;
		expect(banner).toContain("LEBRON JAMES MAKES THE SHOT");

		// Avance rapide : le play-by-play saute de plus de 20 s de jeu, le
		// curseur est repositionne (au lieu de traverser le match en accelere).
		renderer.setTargetTick(3600);
		expect(renderer.tickCursor).toBe(3600);
		renderer.update(1000 / 60);
		const after = view.hudSpies.setCommentary.mock.calls.at(-1)?.[0] as string;
		expect(after).toContain("STEVE NASH STEALS THE BALL");
		renderer.destroy();
	});
});
