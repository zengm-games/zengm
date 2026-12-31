/**
 * Test headless de la visionneuse 2D (basket) : valide la chaine de donnees du
 * P1 sans navigateur — descripteur -> moteur -> LivePlayback -> rendu.
 *
 * Verifie ce qui fait la valeur de la fonctionnalite : les joueurs BOUGENT, le
 * ballon vit, le rendu consomme des frames, et le match rejoue est bien celui
 * d'origine (meme score final que le box score).
 */
import { assert, beforeAll, test } from "vitest";
import {
	DEFAULT_TRAJECTORY_DECIMATION,
	engineOptionsFromReplay,
	type Zengm2dReplayDescriptor,
} from "../../../common/zengm2dReplay.basketball.ts";
import { resetG } from "../../../test/helpers.ts";
import { g } from "../../../worker/util/index.ts";
import {
	simulateFromReplay,
	zengm2dResult,
} from "../../../worker/core/game/zengm2dBridge.basketball.ts";
import { MatchSimulation } from "../../../../zengm2d/engine/src/simulation.ts";
import {
	createPolicy,
	NEURAL_POLICY_ID,
} from "../../../../zengm2d/engine/src/policy/selection.ts";
import { MatchRenderer } from "../../../../zengm2d/render/src/renderer.ts";
import { LivePlayback } from "../../../../zengm2d/render/src/playback.ts";
import { RecordingContext } from "../../../../zengm2d/render/src/recordingContext.ts";
import { player, team } from "../../../worker/core/index.ts";
import { COMPOSITE_WEIGHTS } from "../../../common/constants.ts";

const makePlayer = (pid: number, strength: number) => {
	const stat: Record<string, number> = {};
	for (const key of player.stats.raw) {
		if (key !== "minAvailable") {
			stat[key] = 0;
		}
	}
	const compositeRating: Record<string, number> = {};
	for (const key of Object.keys(COMPOSITE_WEIGHTS)) {
		compositeRating[key] = 0.5 + strength;
	}
	return {
		id: pid,
		name: `Player ${pid}`,
		pos: "PG",
		jerseyNumber: pid,
		heightInMeters: 2,
		injured: false,
		newInjury: false,
		injury: { gamesRemaining: 0, playingThrough: false },
		skills: [],
		compositeRating,
		stat,
	};
};

const makeTeam = (tid: number, strength: number) => {
	const stat: Record<string, any> = {};
	for (const key of team.stats.raw) {
		if (!key.startsWith("opp")) {
			stat[key] = 0;
		}
	}
	stat.ba = 0;
	stat.ptsQtrs = [0];
	return {
		id: tid,
		abbrev: `T${tid}`,
		region: `Region ${tid}`,
		name: `Team ${tid}`,
		ovr: 50,
		won: 0,
		lost: 0,
		tied: undefined,
		otl: undefined,
		pace: 100,
		stat,
		player: Array.from({ length: 10 }, (_, i) =>
			makePlayer(tid * 100 + i, strength),
		),
	};
};

let descriptor: Zengm2dReplayDescriptor;
let finalScore: [number, number];

beforeAll(async () => {
	resetG();
	const result = (await zengm2dResult({
		gid: 77,
		day: 3,
		teams: [makeTeam(0, 0.1), makeTeam(1, 0)],
		homeCourtFactor: 1,
		neutralSite: false,
	})) as any;
	descriptor = result.zengm2d as Zengm2dReplayDescriptor;
	finalScore = [result.team[0].stat.pts, result.team[1].stat.pts];
});

test("le descripteur decrit le match et reste compact", () => {
	assert.ok(descriptor, "descripteur absent");
	assert.strictEqual(descriptor.seed, "zengm2d:bridge:77:3:0:1:1");
	assert.strictEqual(descriptor.config.ticksPerSecond, 60);
	assert.ok(JSON.stringify(descriptor).length < 20_000);
	assert.strictEqual(DEFAULT_TRAJECTORY_DECIMATION, 6);
});

test("les joueurs bougent et le ballon vit (donnees de la visionneuse)", () => {
	// Meme chemin que la visionneuse : le moteur avance a la demande du rendu.
	const sim = new MatchSimulation(engineOptionsFromReplay(descriptor));
	const playback = new LivePlayback(sim, {
		seed: descriptor.seed,
		engineVersion: descriptor.engineVersion,
		modelVersion: descriptor.modelVersion,
		policyId: descriptor.policyId,
		home: { tid: 0, abbrev: "T0", name: "T0" },
		away: { tid: 1, abbrev: "T1", name: "T1" },
	});

	playback.advanceTo(0);
	const first = playback.sampleAt(0);
	assert.ok(
		first && first.players.length === 2 * descriptor.config.numPlayersOnCourt,
	);

	// 20 secondes de temps de jeu plus tard : les positions ont change.
	playback.advanceTo(60 * 20);
	const later = playback.sampleAt(60 * 20);
	assert.ok(later);

	const moved = first.players.filter((p, index) => {
		const next = later.players[index];
		return (
			next && (Math.abs(next.x - p.x) > 0.01 || Math.abs(next.y - p.y) > 0.01)
		);
	});
	assert.ok(
		moved.length >= 5,
		`joueurs immobiles : ${first.players.length - moved.length}`,
	);

	// Le ballon est porte ou en vol, jamais fige a l'origine du terrain.
	assert.ok(first.ball.x > 0 && first.ball.x < descriptor.config.courtLength);
	assert.ok(first.ball.y > 0 && first.ball.y < descriptor.config.courtWidth);
});

test("le rendu consomme les frames du match en direct", () => {
	const sim = new MatchSimulation(engineOptionsFromReplay(descriptor));
	const playback = new LivePlayback(sim, {
		seed: descriptor.seed,
		engineVersion: descriptor.engineVersion,
		modelVersion: descriptor.modelVersion,
		policyId: descriptor.policyId,
		home: { tid: 0, abbrev: "T0", name: "T0" },
		away: { tid: 1, abbrev: "T1", name: "T1" },
	});
	const ctx = new RecordingContext();
	const renderer = new MatchRenderer({
		canvas: {
			width: 1280,
			height: 800,
			clientWidth: 1280,
			clientHeight: 800,
		} as any,
		source: playback,
		cfg: descriptor.config,
		context: ctx as any,
		devicePixelRatio: () => 2,
		now: () => 0,
	});

	ctx.reset();
	for (let i = 0; i < 120; i++) {
		renderer.step(1000 / 60, true);
	}

	// Le terrain est dessine et les joueurs sont des disques (arc).
	assert.ok(
		ctx.calls.length > 1000,
		`trop peu de commandes : ${ctx.calls.length}`,
	);
	assert.ok(ctx.count("arc") > 0, "aucun joueur dessine");
	assert.ok(renderer.tickCursor > 0, "le rendu n'a pas avance");
});

test("le rendu Canvas suit le rythme mesure du play-by-play", () => {
	const sim = new MatchSimulation(engineOptionsFromReplay(descriptor));
	const playback = new LivePlayback(sim, {
		seed: descriptor.seed,
		engineVersion: descriptor.engineVersion,
		modelVersion: descriptor.modelVersion,
		policyId: descriptor.policyId,
		home: { tid: 0, abbrev: "T0", name: "T0" },
		away: { tid: 1, abbrev: "T1", name: "T1" },
	});
	const ctx = new RecordingContext();
	const renderer = new MatchRenderer({
		canvas: {
			width: 1280,
			height: 800,
			clientWidth: 1280,
			clientHeight: 800,
		} as any,
		source: playback,
		cfg: descriptor.config,
		context: ctx as any,
		devicePixelRatio: () => 2,
		now: () => 0,
		// Rythme mesure du play-by-play : 240 ticks moteur par seconde murale.
		speed: 1,
		pace: 240,
	});

	renderer.setTargetTick(0);
	let pbpTick = 0;
	for (let frame = 0; frame < 60; frame++) {
		pbpTick += 4;
		renderer.setTargetTick(pbpTick);
		renderer.step(1000 / 60, false);
	}
	// Le curseur avance au rythme du play-by-play (240 ticks en 1 s) et non a
	// speed * ticksPerSecond (60) : les joueurs ne sont plus figes.
	assert.ok(
		renderer.tickCursor > 200,
		`curseur trop lent : ${renderer.tickCursor}`,
	);
	assert.ok(
		renderer.tickCursor < 400,
		`curseur trop rapide : ${renderer.tickCursor}`,
	);

	// Sans rythme mesure, la lecture libre reste calee sur la vitesse.
	renderer.setPace(null);
	renderer.setTargetTick(null);
	const before = renderer.tickCursor;
	for (let frame = 0; frame < 60; frame++) {
		renderer.step(1000 / 60, false);
	}
	const advanced = renderer.tickCursor - before;
	assert.ok(
		advanced > 55 && advanced < 65,
		`lecture libre : ${advanced} ticks/s`,
	);
});

test("le rejeu reproduit exactement le match simule (coherence box score)", () => {
	const replayed = simulateFromReplay(descriptor);
	assert.strictEqual(replayed.simHash, descriptor.simHash);
	assert.deepStrictEqual(replayed.score, finalScore);
	// Le score final du rejeu correspond a celui du box score de la ligue.
	assert.strictEqual(
		g.get("numPlayersOnCourt"),
		descriptor.config.numPlayersOnCourt,
	);
});

/**
 * La visionneuse 2D doit rejouer avec la MEME politique que le worker, sinon
 * elle affiche un autre match que le box score. `policySelection` est le canal
 * prevu pour ca (les descripteurs anterieurs n'ont pas le champ -> heuristique).
 */
test("le descripteur transporte la politique a rejouer", async () => {
	assert.strictEqual(descriptor.policySelection, "heuristic");

	const heuristic = await createPolicy(descriptor.policySelection);
	const options = engineOptionsFromReplay(descriptor, { policy: heuristic });
	assert.strictEqual(options.policy?.id, "heuristic-v1");
	assert.strictEqual(
		new MatchSimulation(options).run().simHash,
		descriptor.simHash,
	);

	// Modele entraine : meme graine, decideur different -> match different mais
	// stable (et le rejeu redonne exactement le match du modele).
	const neural = await createPolicy("neural");
	const neuralOptions = {
		...descriptor,
		policySelection: "neural" as const,
		policyId: NEURAL_POLICY_ID,
	};
	const neuralReplay = simulateFromReplay(neuralOptions, { policy: neural });
	assert.strictEqual(neuralReplay.policyId, NEURAL_POLICY_ID);
	assert.notStrictEqual(neuralReplay.simHash, descriptor.simHash);
	const neuralReplayAgain = simulateFromReplay(neuralOptions, {
		policy: neural,
	});
	assert.strictEqual(neuralReplayAgain.simHash, neuralReplay.simHash);
}, 30_000);
