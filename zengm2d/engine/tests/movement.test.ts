import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTIONS, FEATURE_COUNT } from "../src/features.ts";
import { computeMoveIntents } from "../src/policy/movement.ts";
import type { CoverageKind } from "../src/defensiveProfile.ts";
import type { MoveIntent, PolicyView } from "../src/policy/policy.ts";
import type { Rng } from "../src/rng.ts";
import { NBA_CONFIG } from "../src/sportConfig.ts";
import { emptyAttributes } from "../src/attributes.ts";

/**
 * Le mouvement collectif (coupes, reaction defensive) est la couche qui decide
 * ou jouent les dix joueurs ; il influence donc les decisions et les stats. Ces
 * tests pincent le COMPORTEMENT (une coupe existe, est bornee, et le defenseur
 * y repond) pour qu'il ne puisse pas disparaitre silencieusement derriere une
 * recalibration des constantes statistiques.
 */

const HOOP = { x: 27, y: 7.5 };
const OWN_HOOP = { x: 1.5, y: 7.5 };

/** Attaquants eloignes du cercle (coupe eligible), defenseurs en homme a homme. */
const OFFENSE_X = [21.5, 21, 21, 24.5, 24.5];
const OFFENSE_Y = [7.5, 3, 12, 1.8, 13.4];

const makeView = (overrides?: Partial<PolicyView>): PolicyView => {
	const attrs = {
		...emptyAttributes(),
		speed: 70,
		offenseIQ: 70,
		defenseIQ: 70,
	};
	const players = [];
	for (let i = 0; i < 10; i++) {
		const team = (i < 5 ? 0 : 1) as 0 | 1;
		const index = i % 5;
		players.push({
			pid: i + 1,
			team,
			x: team === 0 ? OFFENSE_X[index] : OFFENSE_X[index] - 1.6,
			y: team === 0 ? OFFENSE_Y[index] : OFFENSE_Y[index] - 0.4,
			vx: 0,
			vy: 0,
			attrs,
			fouls: 0,
			onCourt: true,
			assignedManPid: team === 1 ? index + 1 : null,
			stamina: 100,
		});
	}
	const spots: Record<number, { x: number; y: number }> = {};
	for (let i = 0; i < 5; i++) {
		spots[i + 1] = { x: OFFENSE_X[i], y: OFFENSE_Y[i] };
	}
	return {
		tick: 600,
		players,
		ball: { x: OFFENSE_X[0], y: OFFENSE_Y[0], z: 1, holderId: 1 },
		ballMode: "held",
		hoop: HOOP,
		ownHoop: OWN_HOOP,
		possession: 0,
		handlerPid: 1,
		shotClock: 18,
		period: 2,
		clockRemaining: 400,
		scoreDiff: 3,
		possessionElapsed: 0,
		plannedShotAt: 14,
		spotAssignments: spots,
		plannedZone: "threePointer",
		shotQuality: 0.6,
		ballScreen: false,
		contest: 0.4,
		actionMask: new Array(ACTIONS.length).fill(0),
		features: new Array(FEATURE_COUNT).fill(0.1),
		inAttackZoneBonus: 0,
		cfg: NBA_CONFIG,
		// N'importe quel acces au RNG pendant le mouvement est une erreur : le
		// deplacement doit rester une fonction pure de la geometrie.
		rng: new Proxy({} as Rng, {
			get() {
				throw new Error("le mouvement ne doit pas consommer le RNG");
			},
		}),
		...overrides,
	};
};

const byPid = (intents: MoveIntent[]): Map<number, MoveIntent> =>
	new Map(intents.map((intent) => [intent.pid, intent]));

const moveOf = (view: PolicyView, pid: number): MoveIntent =>
	byPid(computeMoveIntents(view)).get(pid)!;

const dist = (
	a: { x: number; y: number },
	b: { x: number; y: number },
): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Balaye une possession entiere et rend la pose demandee a chaque instant. */
const sweep = (
	elapsedSeconds: number[],
	overrides?: Partial<PolicyView>,
): Map<number, MoveIntent>[] => {
	const view = makeView(overrides);
	return elapsedSeconds.map((elapsed) =>
		byPid(
			computeMoveIntents({
				...view,
				possessionElapsed: elapsed,
				tick: 600 + elapsed * 60,
			}),
		),
	);
};

const everyTenth = (from: number, to: number): number[] => {
	const out: number[] = [];
	for (let t = from; t <= to; t += 0.2) {
		out.push(Number(t.toFixed(1)));
	}
	return out;
};

test("mouvement : un intent par joueur sur le terrain, tous sur le parquet", () => {
	const view = makeView();
	const intents = computeMoveIntents(view);
	assert.equal(intents.length, 10);
	for (const intent of intents) {
		assert.ok(
			intent.x >= 0 && intent.x <= NBA_CONFIG.courtLength,
			`x=${intent.x}`,
		);
		assert.ok(
			intent.y >= 0 && intent.y <= NBA_CONFIG.courtWidth,
			`y=${intent.y}`,
		);
		assert.ok(Number.isFinite(intent.x) && Number.isFinite(intent.y));
	}
});

test("mouvement : deterministe et sans RNG", () => {
	const view = makeView({ possessionElapsed: 6 });
	assert.deepEqual(computeMoveIntents(view), computeMoveIntents(view));
	// Le rng injecte leve si on y touche ; et Math.random ne doit pas servir non
	// plus : le mouvement doit rester reproductible d'une machine a l'autre.
	const original = Math.random;
	Math.random = () => {
		throw new Error("le mouvement ne doit pas appeler Math.random");
	};
	try {
		computeMoveIntents(view);
	} finally {
		Math.random = original;
	}
});

test("mouvement : une coupe a lieu, elle va au panier puis rentre", () => {
	const frames = sweep(everyTenth(0, 13));
	const cutters = new Set<number>();
	for (const frame of frames) {
		for (const [pid, intent] of frame) {
			if (intent.state === "CUT") {
				cutters.add(pid);
			}
		}
	}
	assert.ok(cutters.size >= 1, `coupeurs observes : ${[...cutters]}`);
	assert.ok(
		cutters.size <= 1,
		`un coupeur par possession au plus (moteur 1.14.0), vu ${cutters.size}`,
	);
	assert.ok(!cutters.has(1), "le porteur ne se coupe pas lui-meme");

	// Chaque coupeur s'approche nettement du cercle, puis y renonce.
	for (const pid of cutters) {
		const view = makeView();
		const start = dist(view.spotAssignments[pid], HOOP);
		let closest = Infinity;
		let cuttingFrames = 0;
		for (const frame of frames) {
			const intent = frame.get(pid);
			if (!intent) {
				continue;
			}
			closest = Math.min(closest, dist(intent, HOOP));
			if (intent.state === "CUT") {
				cuttingFrames++;
			}
		}
		assert.ok(closest < start - 3, `pid ${pid} : ${start} -> ${closest}`);
		assert.ok(
			closest < 2.6,
			`le coupeur doit atteindre la raquette (${closest})`,
		);
		assert.ok(
			cuttingFrames > 3 && cuttingFrames < 40,
			`duree de coupe = ${cuttingFrames} images`,
		);
	}

	// La derniere image de possession ne montre plus personne en coupe.
	const last = frames[frames.length - 1];
	for (const [, intent] of last) {
		assert.notEqual(intent.state, "CUT", "une coupe doit se terminer");
	}
});

test("mouvement : le defenseur talonne l'homme qui coupe", () => {
	const view = makeView();
	// On ne suppose pas qui coupe : on prend le premier attaquant en coupe, et son
	// homme designe le defenseur qui doit le talonner.
	let trailed = false;
	for (const elapsed of everyTenth(0, 13)) {
		const intents = byPid(
			computeMoveIntents({
				...view,
				possessionElapsed: elapsed,
				tick: 600 + elapsed * 60,
			}),
		);
		const cutter = view.players.find(
			(p) =>
				p.team === 0 &&
				p.pid !== view.handlerPid &&
				intents.get(p.pid)?.state === "CUT",
		);
		if (!cutter) {
			continue;
		}
		const guard = view.players.find(
			(p) => p.team === 1 && p.assignedManPid === cutter.pid,
		);
		assert.ok(guard, `aucun defenseur attitre a pid ${cutter.pid}`);
		const defender = intents.get(guard.pid);
		assert.ok(defender, "le defenseur du coupeur doit recevoir un intent");
		if (defender.state !== "TRAIL") {
			continue;
		}
		trailed = true;
		// Entre son homme et le panier ATTAQUE (le cercle que la defense protege) :
		// il est cote cercle par rapport a la position reelle de son homme (et pas
		// par rapport a sa cible, qui peut etre a 0,1 m et ne prouverait donc rien).
		const guardSide = dist(defender, HOOP);
		const manSide = dist(cutter, HOOP);
		assert.ok(
			guardSide < manSide - 0.3,
			`defenseur a ${guardSide.toFixed(2)} m du cercle, son homme a ${manSide.toFixed(2)}`,
		);
		assert.ok(
			dist(defender, cutter) < 2.2,
			`talonnage trop loose : ${dist(defender, cutter)}`,
		);
	}
	assert.ok(trailed, "aucun defenseur n'a talonne la coupe");
});

test("mouvement : cote faible, le defenseur rentre vers la raquette", () => {
	const view = makeView();
	// pid 5 (coup d'envoi cote y=13.4) est loin de la balle (y=7.5) : son homme
	// pid 10 doit saigner vers la raquette au lieu de coller la ligne de fond.
	const man = view.players.find((p) => p.pid === 5)!;
	assert.ok(
		dist(man, view.ball) > 4.5,
		"precondition : cote faible eloigne du ballon",
	);
	const intents = byPid(computeMoveIntents(view));
	const defender = intents.get(10)!;
	assert.equal(defender.state, "HELP");
	assert.ok(
		dist(defender, HOOP) < dist(man, HOOP) - 1,
		`le defenseur cote faible doit rentrer (${dist(defender, HOOP)} vs ${dist(man, HOOP)})`,
	);
});

test("mouvement : raquette deja occupee, aucune coupe n'est lancee", () => {
	const crowded = makeView();
	// Deux attaquants deja dans la raquette.
	const players = crowded.players.map((p) =>
		p.pid === 4 || p.pid === 5
			? { ...p, x: HOOP.x - 1.2, y: HOOP.y + (p.pid === 4 ? -0.6 : 0.6) }
			: p,
	);
	const frames = sweep(everyTenth(0, 13), { ...crowded, players });
	let cuts = 0;
	for (const frame of frames) {
		for (const [, intent] of frame) {
			if (intent.state === "CUT") {
				cuts++;
			}
		}
	}
	assert.equal(cuts, 0, "on n'entasse pas la raquette");
});

test("mouvement : pas de coupe quand la possession doit finir", () => {
	const normal = sweep(everyTenth(0, 13));
	assert.ok(
		normal.some((frame) =>
			[...frame.values()].some((intent) => intent.state === "CUT"),
		),
		"precondition : des coupes ont lieu en possession normale",
	);
	const late = sweep(everyTenth(0, 13), { plannedShotAt: 3 });
	for (const frame of late) {
		for (const [, intent] of frame) {
			assert.notEqual(
				intent.state,
				"CUT",
				"tir prevu dans 3 s : plus de coupe nouvelle",
			);
		}
	}
});

test("mouvement : le defenseur sans homme revient vers son panier", () => {
	const view = makeView();
	const players = view.players.map((p) =>
		p.pid === 10 ? { ...p, assignedManPid: null } : p,
	);
	const intents = byPid(computeMoveIntents({ ...view, players }));
	const helper = intents.get(10)!;
	assert.equal(helper.state, "HELP");
	assert.ok(
		dist(helper, HOOP) <
			dist(
				players.find((p) => p.pid === 10)!,
				HOOP,
			),
	);
});

test("mouvement : le porteur reste fidele a la zone de tir prevue", () => {
	const view = makeView();
	// Defenseur goal-side : pas de boulevard, le porteur reste sur sa tache.
	view.players = view.players.map((p) =>
		p.pid === 6 ? { ...p, x: 23.5, y: 7.5 } : p,
	);
	const intents = byPid(computeMoveIntents(view));
	const handler = intents.get(1)!;
	assert.equal(handler.state, "HANDLER");
	// Sa cible est le spot planifie (a l'oscillation pres), pas le panier.
	assert.ok(
		dist(handler, view.spotAssignments[1]) < 1.2,
		`ecart=${dist(handler, view.spotAssignments[1])}`,
	);
});

/* --------------------------------------------------------------- les ecrans */

/**
 * Geometrie d'aile : pid2 est le plus grand, pid3 le plus vif et proche de lui,
 * pid8 garde pid3. C'est la configuration ou un ecran a du sens.
 */
const makeScreenView = (elapsed: number): PolicyView => {
	const base = makeView();
	const attrs = base.players[0].attrs;
	const tall = { ...attrs, height: 2.13 };
	const quick = { ...attrs, speed: 88, offenseIQ: 80 };
	const spots: Record<number, { x: number; y: number }> = {
		1: { x: 21.5, y: 7.5 },
		2: { x: 21, y: 9.5 },
		3: { x: 22, y: 12 },
		4: { x: 24.5, y: 1.8 },
		5: { x: 24.5, y: 13.4 },
	};
	const players = base.players.map((p) => {
		if (p.team === 0) {
			const spot = spots[p.pid];
			return {
				...p,
				x: spot.x,
				y: spot.y,
				attrs: p.pid === 2 ? tall : p.pid === 3 ? quick : attrs,
			};
		}
		// Defenseur a sa position de deny (regle corrigee : cote panier attaque).
		const deny = denyOf(spots[p.assignedManPid as number]);
		return { ...p, x: deny.x, y: deny.y };
	});
	return {
		...base,
		players,
		spotAssignments: spots,
		ball: { x: 21.5, y: 7.5, z: 1, holderId: 1 },
		possessionElapsed: elapsed,
	};
};

/** Position deny attendue du defenseur de `spot` : entre son homme et le
 * panier ATTAQUE, a la profondeur deny (1,6 m) — la meme regle que movement.ts.
 * (Avant le fix moteur 1.10.0, la fixture placait les defenseurs cote ownHoop.) */
const denyOf = (spot: { x: number; y: number }) => {
	const dx = HOOP.x - spot.x;
	const dy = HOOP.y - spot.y;
	const len = Math.hypot(dx, dy) || 1;
	return { x: spot.x + (dx / len) * 1.6, y: spot.y + (dy / len) * 1.6 };
};

const intentsAt = (elapsed: number) =>
	byPid(computeMoveIntents(makeScreenView(elapsed)));

test("ecran : il s'etablit, il est tenu sans bouger, puis il se relache", () => {
	const setters = new Set<number>();
	let heldFrames = 0;
	for (const elapsed of everyTenth(0, 12)) {
		for (const [pid, intent] of intentsAt(elapsed)) {
			if (intent.state === "SCREEN") {
				setters.add(pid);
				heldFrames++;
			}
		}
	}
	assert.deepEqual([...setters], [2], `poseurs observes : ${[...setters]}`);
	assert.ok(
		heldFrames > 5 && heldFrames < 90,
		`duree d'ecran = ${heldFrames} images`,
	);

	// Le poseur est le plus grand, et il ne se deplace plus une fois l'ecran tenu :
	// un ecran qui oscille est un ecran en mouvement, donc une faute.
	const heldA = intentsAt(4.1).get(2)!;
	const heldB = intentsAt(4.7).get(2)!;
	assert.equal(heldA.x, heldB.x);
	assert.equal(heldA.y, heldB.y);
	// Sa destination est la meme en marche et en position : ce qui prouve qu'il
	// marchait, c'est l'ecart entre sa cible et l'endroit ou il est encore.
	const walking = makeScreenView(2.7).players.find((p) => p.pid === 2)!;
	assert.ok(
		Math.hypot(heldA.x - walking.x, heldA.y - walking.y) > 0.4,
		"le poseur n'avait pas de terrain a couvrir avant son ecran",
	);
	// Relache : il retourne a son spot.
	const released = intentsAt(8.9).get(2)!;
	assert.notEqual(released.state, "SCREEN");
});

test("ecran : distance legale au defenseur, jamais dans son corps", () => {
	let checked = 0;
	for (const elapsed of everyTenth(2.6, 5.6)) {
		const intents = intentsAt(elapsed);
		const setter = intents.get(2)!;
		if (setter.state !== "SCREEN") {
			continue;
		}
		checked++;
		// pid8 garde le coureur pid3 : l'ecran se pose a cote de lui.
		const guard = denyOf({ x: 22, y: 12 }); // spot du coureur pid 3
		const gap = Math.hypot(setter.x - guard.x, setter.y - guard.y);
		assert.ok(
			gap >= 0.6,
			`ecran pose a ${gap} m du defenseur (separation minimale 0,6 m)`,
		);
		assert.ok(
			gap <= 2.2,
			`ecran pose a ${gap} m : trop loin pour gener qui que ce soit`,
		);
	}
	assert.ok(checked > 5, "aucun ecran observe sur la fenetre");
});

test("ecran : le coureur part apres l'etablissement et contourne l'ecran", () => {
	const setAt = 2.6 + 1;
	// Avant l'ecran, le coureur ne coupe pas.
	assert.notEqual(
		intentsAt(2.2).get(3)?.state,
		"CUT",
		"le coureur est parti avant l'ecran",
	);
	const firstCut = everyTenth(0, 8).find(
		(elapsed) => intentsAt(elapsed).get(3)?.state === "CUT",
	);
	assert.ok(firstCut !== undefined, "le coureur n'a jamais coupe");
	assert.ok(
		firstCut >= setAt,
		`coupe a ${firstCut} s, ecran etabli a ${setAt} s`,
	);

	// Le contournement : la cible du debut de course n'est pas sur la ligne
	// directe spot -> raquette, elle passe a l'epaule de l'ecran.
	const spot = { x: 22, y: 12 };
	const lane = { x: 26.1, y: 6.05 };
	const early = intentsAt(firstCut + 0.6).get(3)!;
	const along =
		(early.x - spot.x) * (lane.y - spot.y) -
		(early.y - spot.y) * (lane.x - spot.x);
	const norm = Math.hypot(lane.x - spot.x, lane.y - spot.y) || 1;
	assert.ok(
		Math.abs(along / norm) > 0.8,
		`route trop directe, ecran non contourne (ecart ${Math.abs(along / norm).toFixed(2)} m)`,
	);
});

test("ecran : un seul par possession, jamais sur le porteur, jamais sans partenaire proche", () => {
	const setters = new Set<number>();
	for (const elapsed of everyTenth(0, 13)) {
		for (const [pid, intent] of intentsAt(elapsed)) {
			if (intent.state === "SCREEN") {
				setters.add(pid);
			}
			assert.notEqual(
				pid === 1 && intent.state === "SCREEN",
				true,
				"le porteur pose un ecran",
			);
		}
	}
	assert.equal(setters.size, 1, `poseurs sur la possession : ${[...setters]}`);

	// Si le plus grand est seul a une extremite, personne n'est a portee : pas d'ecran.
	const lonely = makeScreenView(3.6);
	// pid 2 isole au milieu du terrain : tous ses partenaires a plus de 5,5 m.
	const players = lonely.players.map((p) =>
		p.pid === 2 ? { ...p, x: 14.5, y: 7.5 } : p,
	);
	const spots = { ...lonely.spotAssignments, 2: { x: 14.5, y: 7.5 } };
	const intents = byPid(
		computeMoveIntents({ ...lonely, players, spotAssignments: spots }),
	);
	assert.notEqual(
		intents.get(2)?.state,
		"SCREEN",
		"ecran pose pour un partenaire hors de portee",
	);
});

/**
 * Couloirs de transition (moteur 1.14.0). Le « clear out » continu a ete retire :
 * avec la carte de spots elargie, les spots peripheriques ne croisent plus la
 * cible du porteur, et le deplacement permanent du spot d'un coequipier coutait
 * de la distance sans gain d'enveloppe. A la place : un attaquant encore dans
 * sa moitie vise le couloir lateral a mi-terrain, a la hauteur de son spot ;
 * le coureur axial (tete de raquette) attend 1,2 s avant de monter ; un joueur
 * deja dans la moitie d'attaque vise directement son spot.
 */
test("transition : les ailiers prennent le couloir lateral avant le spot", () => {
	const view = makeView();
	// Le corner pid 5 (spot x=24.5, y=13.4) est encore dans sa moitie (x=4).
	const corner = view.players.find((p) => p.pid === 5)!;
	corner.x = 4;
	corner.y = 8;
	const intent = moveOf(view, 5);
	assert.equal(intent.state, "SPOT");
	assert.ok(
		Math.abs(intent.x - NBA_CONFIG.courtLength / 2) < 0.8,
		`couloir attendu a mi-terrain, recu x=${intent.x.toFixed(1)}`,
	);
	assert.ok(
		Math.abs(intent.y - view.spotAssignments[5].y) < 0.8,
		`couloir attendu a la hauteur du spot (${view.spotAssignments[5].y}), recu y=${intent.y.toFixed(1)}`,
	);
});

test("transition : le coureur axial attend avant de monter, puis vise son spot", () => {
	const view = makeView({ possessionElapsed: 0.4 });
	// pid 2 est non-porteur ; on lui donne un spot axial (y = hoop.y).
	view.spotAssignments[2] = { x: 21, y: 7.5 };
	const trailer = view.players.find((p) => p.pid === 2)!;
	trailer.x = 4;
	trailer.y = 7.5;
	const waiting = moveOf(view, 2);
	assert.equal(waiting.state, "SPOT");
	assert.ok(
		Math.abs(waiting.x - trailer.x) < 0.8 &&
			Math.abs(waiting.y - trailer.y) < 0.8,
		`le trailer doit attendre pres de sa position, recu (${waiting.x.toFixed(1)}, ${waiting.y.toFixed(1)})`,
	);
	const laterView = makeView({ possessionElapsed: 2 });
	laterView.spotAssignments[2] = { x: 21, y: 7.5 };
	laterView.players.find((p) => p.pid === 2)!.x = 4;
	laterView.players.find((p) => p.pid === 2)!.y = 7.5;
	const later = moveOf(laterView, 2);
	assert.ok(
		Math.abs(later.x - 21) < 1 && Math.abs(later.y - 7.5) < 1,
		`apres 1,2 s le trailer monte vers son spot, recu (${later.x.toFixed(1)}, ${later.y.toFixed(1)})`,
	);
});

test("transition : apres un panier marque, la defense part vers les couloirs", () => {
	const view = makeView({ ballMode: "drop" });
	const intents = byPid(computeMoveIntents(view));
	// pid 8 defend pid 3, dont le spot est a y=12 : pendant la chute au filet il
	// vise le milieu du terrain a cette hauteur.
	const guard = intents.get(8)!;
	assert.equal(guard.state, "SAFETY");
	assert.ok(
		Math.abs(guard.x - NBA_CONFIG.courtLength / 2) < 0.8,
		`couloir milieu attendu, recu x=${guard.x.toFixed(1)}`,
	);
	assert.ok(
		Math.abs(guard.y - view.spotAssignments[3].y) < 0.8,
		`couloir attendu a y=${view.spotAssignments[3].y}, recu ${guard.y.toFixed(1)}`,
	);
	// Hors chute au filet, ce n'est pas un etat de replacement.
	const held = byPid(computeMoveIntents(makeView()));
	assert.notEqual(held.get(8)!.state, "SAFETY");
});

test("spacing : un joueur loin du ballon reste tenu a son spot", () => {
	const view = makeView();
	// pid 5 tient le corner oppose, le porteur est a la tete : rien a degager.
	const handler = view.players.find((p) => p.pid === 1)!;
	handler.x = 18.4;
	handler.y = 7.6;
	const intent = moveOf(view, 5);
	assert.ok(
		dist(intent, view.spotAssignments[5]) < 0.7,
		`deserte son spot de ${dist(intent, view.spotAssignments[5]).toFixed(2)} m sans raison`,
	);
});

test("spacing : degegement continu, jamais a coups", () => {
	const view = makeView();
	const handler = view.players.find((p) => p.pid === 1)!;
	const crowded = view.spotAssignments[3];
	handler.x = crowded.x;
	handler.y = crowded.y;
	const first = moveOf(view, 3);
	handler.x = crowded.x + 0.05;
	const second = moveOf(view, 3);
	assert.ok(
		dist(first, second) < 0.3,
		`la cible saute de ${dist(first, second).toFixed(2)} m pour 5 cm de ballon`,
	);
});

/* -------------------------------------------------- ecran sur ballon (PnR) */

/** Vue PnR : porteur haut (10 m du cercle), grand poseur pid 2, defenseur pid 6. */
const makeBallScreenView = (elapsed: number): PolicyView => {
	const base = makeView();
	const attrs = base.players[0].attrs;
	const players = base.players.map((p) => {
		if (p.pid === 1) {
			// Porteur haut sur l'axe : 10 m du cercle (x=17, hoop a x=27).
			return { ...p, x: 17, y: 7.5 };
		}
		if (p.pid === 2) {
			// Le poseur : le plus grand.
			return { ...p, x: 19, y: 9, attrs: { ...attrs, height: 2.13 } };
		}
		if (p.pid === 6) {
			// Defenseur du porteur, au contact.
			return { ...p, x: 17.9, y: 7.2 };
		}
		return p;
	});
	return {
		...base,
		players,
		ball: { x: 17, y: 7.5, z: 1, holderId: 1 },
		ballScreen: true,
		possessionElapsed: elapsed,
		// Le porteur est HAUT, a son spot : l'ecran s'ancre dessus (meme regle
		// que l'ecran sans ballon — le point ne suit pas la position courante).
		spotAssignments: { ...base.spotAssignments, 1: { x: 17, y: 7.5 } },
	};
};

const pnrIntents = (elapsed: number) =>
	byPid(computeMoveIntents(makeBallScreenView(elapsed)));

test("PnR : le poseur tient l'ecran sur ballon, immobile, puis roule", () => {
	// Tenue : pendant set+hold, le poseur est en SCREEN a un point stable.
	const heldA = pnrIntents(3.6).get(2)!;
	const heldB = pnrIntents(4.2).get(2)!;
	assert.equal(heldA.state, "SCREEN");
	assert.equal(heldB.state, "SCREEN");
	assert.equal(heldA.x, heldB.x);
	assert.equal(heldA.y, heldB.y);
	const handlerA = makeBallScreenView(3.6).players.find((p) => p.pid === 1)!;
	assert.ok(
		dist(heldA, handlerA) < 4.5 && dist(heldA, handlerA) > 0.8,
		`ecran pose a ${dist(heldA, handlerA).toFixed(2)} m du porteur (ni loin, ni dans son corps)`,
	);
	// Relache : le poseur ROULE vers la raquette (etat CUT, cible proche cercle).
	const rolled = pnrIntents(6.2).get(2)!;
	assert.equal(rolled.state, "CUT");
	assert.ok(
		dist(rolled, HOOP) < 2.6,
		`roll a ${dist(rolled, HOOP).toFixed(2)} m du cercle`,
	);
});

test("PnR : le porteur double l'ecran vers le cercle", () => {
	const drive = pnrIntents(4.0).get(1)!;
	const handlerNow = makeBallScreenView(4.0).players.find((p) => p.pid === 1)!;
	assert.equal(drive.state, "HANDLER");
	// Premiere jambe : doubler l'epaule de l'ecran — la cible plonge vers le
	// panier attaque (le drive commence, ce n'est plus une attente sur spot).
	assert.ok(
		dist(drive, HOOP) < dist(handlerNow, HOOP) - 1,
		`cible porteur a ${dist(drive, HOOP).toFixed(2)} m du cercle contre ${dist(handlerNow, HOOP).toFixed(2)} m`,
	);
	// Deuxieme jambe : epaule passee, il attaque le cercle. Le fixture est figé :
	// on deplace le porteur A l'epaule (comme apres la premiere jambe) et la
	// cible doit devenir la finition au cercle, pas l'epaule deja franchie.
	const atElbow = makeBallScreenView(6.0);
	const elbowP = atElbow.players.find((p) => p.pid === 1)!;
	atElbow.players = atElbow.players.map((p) =>
		p.pid === 1 ? { ...p, x: 18.7, y: 8.4 } : p,
	);
	const finish = byPid(computeMoveIntents(atElbow)).get(1)!;
	void elbowP;
	assert.ok(
		dist(finish, HOOP) < 5.5,
		`cible finale a ${dist(finish, HOOP).toFixed(2)} m du cercle : le drive ne finit pas`,
	);
});

test("PnR : le defenseur du porteur coule derriere l'ecran (drop)", () => {
	const drop = pnrIntents(4.0).get(6)!;
	assert.equal(drop.state, "DROP");
	const handlerNow = makeBallScreenView(4.0).players.find((p) => p.pid === 1)!;
	// Goal-side de l'ecran : plus pres du cercle que le porteur, mais pas au contact.
	assert.ok(
		dist(drop, HOOP) < dist(handlerNow, HOOP) - 1.5,
		`drop a ${dist(drop, HOOP).toFixed(2)} m du cercle (porteur a ${dist(handlerNow, HOOP).toFixed(2)} m)`,
	);
});

test("PnR : sans plan, aucun DROP ni SCREEN sur ballon", () => {
	const view = makeBallScreenView(4.0);
	const intents = byPid(computeMoveIntents({ ...view, ballScreen: false }));
	for (const [, intent] of intents) {
		assert.notEqual(intent.state, "DROP", "un drop sans PnR planifie");
	}
});
// --- Moteur 1.12.0 : la defense CHoisit sa couverture sur ecran ---------------
// Les trois couvertures partagent le meme plan d'ecran ; seul le placement des deux
// defenseurs changes. Ces tests pinent la GEOMETRIE de chaque couverture, pas un
// compteur : c'est ce qui empechera une calibration future de « reparer » une
// couverture en la deplacant sans le dire.

const pnrView = (elapsed: number, coverage: CoverageKind) => ({
	...makeBallScreenView(elapsed),
	ballScreenCoverage: coverage,
});

const pnrCovered = (elapsed: number, coverage: CoverageKind) =>
	byPid(computeMoveIntents(pnrView(elapsed, coverage)));

test("couverture DROP : le defenseur du porteur coule derriere l'ecran, rien d'autre", () => {
	const intents = pnrCovered(3.6, "drop");
	const onBall = intents.get(6)!; // pid 6 garde le porteur (pid 1)
	assert.equal(onBall.state, "DROP");
	for (const intent of intents.values()) {
		assert.ok(
			intent.state !== "SWITCH" &&
				intent.state !== "ICE" &&
				intent.state !== "TAG",
			"couverture etrangere au drop: " + intent.state,
		);
	}
});

test("couverture SWITCH : les deux defenseurs echangent leurs hommes quand l'ecran est pose", () => {
	const view = pnrView(3.6, "switch");
	const intents = pnrCovered(3.6, "switch");
	const handler = view.players.find((p) => p.pid === 1)!;
	const setter = view.players.find((p) => p.pid === 2)!;
	const onBall = intents.get(6)!;
	const onSetter = intents.get(7)!;
	assert.equal(onBall.state, "SWITCH");
	assert.equal(onSetter.state, "SWITCH");
	// Pingees par CIBLE et non par comparaison : les deux attaquants ne sont
	// qu'a 1,7 m l'un de l'autre (l'ecran se pose devant le porteur), donc « plus
	// pres de l'un que de l'autre » ne discrimine rien. Le jeu de pieds ajoute
	// une oscillation, d'ou la tolerance de 0,6 m.
	assert.ok(
		Math.abs(dist(onBall, setter) - 1.6) < 0.6,
		`le grand n'est pas en aval du roller: ${dist(onBall, setter).toFixed(2)} m`,
	);
	assert.ok(
		Math.abs(dist(onSetter, handler) - 1.2) < 0.6,
		`le petit n'est pas a la profondeur de switch sur le porteur: ${dist(
			onSetter,
			handler,
		).toFixed(2)} m`,
	);
});
test("couverture SWITCH : avant l'ecran, personne ne saute (faute et telegraphe)", () => {
	const intents = pnrCovered(1.0, "switch");
	for (const intent of intents.values()) {
		assert.notEqual(
			intent.state,
			"SWITCH",
			"echange declenche avant l'ecran pose",
		);
	}
});

test("couverture ICE : sur un ecran LATERAL, denial du milieu et roll serres", () => {
	// ICE ne se joue que sur un pick lateral (cf. `ICE_MIN_OFF_AXIS_M`) : on
	// place donc le porteur pres de la ligne de fond, a 5,2 m de l'axe.
	const base = pnrView(3.6, "ice");
	const lateral = {
		...base,
		players: base.players.map((q) =>
			q.pid === 1 ? { ...q, x: 17, y: 2.4 } : q,
		),
		ball: { ...base.ball, x: 17, y: 2.4, holderId: 1 },
		spotAssignments: { ...base.spotAssignments, 1: { x: 17, y: 2.4 } },
	};
	const intents = byPid(computeMoveIntents(lateral));
	const handler = lateral.players.find((p) => p.pid === 1)!;
	const setter = lateral.players.find((p) => p.pid === 2)!;
	const onBall = intents.get(6)!;
	const onSetter = intents.get(7)!;
	assert.equal(onBall.state, "ICE");
	assert.equal(onSetter.state, "TAG");
	// Le defenseur se place COTE AXE du porteur : le drive vers le milieu est
	// nie, le porteur est renvoye le long de la ligne de fond.
	const axis = lateral.cfg.courtWidth / 2;
	assert.ok(
		Math.abs(onBall.y - axis) < Math.abs(handler.y - axis),
		`ice: le defenseur n'est pas du cote axial (${onBall.y.toFixed(2)} vs ${handler.y.toFixed(2)}, axe ${axis})`,
	);
	assert.ok(
		Math.abs(onBall.x - lateral.hoop.x) < Math.abs(handler.x - lateral.hoop.x),
		"ice: le defenseur n'est plus entre son homme et le panier",
	);
	// Et le grand serre le roll la ou le deny normal le laisse respirer.
	const normalDeny = dist(pnrCovered(3.6, "drop").get(7)!, setter);
	assert.ok(
		dist(onSetter, setter) < normalDeny + 0.6,
		`tag ICE plus large que le deny normal: ${dist(onSetter, setter).toFixed(2)} vs ${normalDeny.toFixed(2)}`,
	);
});
