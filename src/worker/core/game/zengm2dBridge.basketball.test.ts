import { assert, beforeAll, test } from "vitest";
import { COMPOSITE_WEIGHTS } from "../../../common/constants.ts";
import { resetG } from "../../../test/helpers.ts";
import { g } from "../../util/index.ts";
import {
	createPolicy,
	NEURAL_POLICY_ID,
} from "../../../../zengm2d/engine/src/policy/selection.ts";
import { player, team } from "../index.ts";
import zengm2dBridge from "./zengm2dBridge.ts";
import {
	simulateFromReplay,
	zengm2dResult,
	type Zengm2dReplayDescriptor,
} from "./zengm2dBridge.basketball.ts";

/**
 * Fixture identique a ce que `loadTeams` passe a GameSim : toutes les cles de
 * `stats.raw` existent deja et valent 0 (c'est exactement ce que le pont doit
 * remplir), plus les champs lus par writeGameStats (ovr, bilan, blessure).
 */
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
		won: 10,
		lost: 5,
		tied: undefined,
		otl: undefined,
		pace: 100,
		stat,
		player: Array.from({ length: 10 }, (_, i) =>
			makePlayer(tid * 100 + i, strength),
		),
	};
};

const makeTeams = (): [any, any] => [makeTeam(0, 0.1), makeTeam(1, 0)];

const simulate = async (gid: number) =>
	await zengm2dResult({
		gid,
		day: 7,
		teams: makeTeams(),
		homeCourtFactor: 1,
		neutralSite: false,
	});

beforeAll(() => {
	resetG();
});

test("le moteur 2D est expose pour le basket (dispatch par sport)", () => {
	assert.strictEqual(typeof zengm2dBridge, "function");
});

test("le pont produit un GameResults complet et coherent", async () => {
	const result = await simulate(42);

	assert.strictEqual(result.gid, 42);
	assert.strictEqual(result.day, 7);
	assert.strictEqual(result.team.length, 2);
	assert.strictEqual(result.numPlayersOnCourt, g.get("numPlayersOnCourt"));
	// Le moteur 2D ne produit ni play-by-play ni action "clutch" : les matchs
	// regardes en direct restent simules par le moteur natif (play.ts).
	assert.strictEqual(result.playByPlay, undefined);
	assert.deepStrictEqual(result.clutchPlays, []);

	// Le bilan et l'ovr de l'equipe sont preserves (lus par le box score).
	assert.strictEqual(result.team[0].won, 10);
	assert.strictEqual(result.team[0].lost, 5);
	assert.strictEqual(result.team[0].ovr, 50);

	const numPlayersOnCourt = g.get("numPlayersOnCourt");
	let sumPlusMinus = 0;

	for (const t of result.team) {
		const players = t.player as any[];
		const sumOf = (key: string) =>
			players.reduce((acc: number, p: any) => acc + p.stat[key], 0);

		// Toutes les cles attendues par le reste du worker existent (sinon le box
		// score affiche NaN ou plante).
		for (const key of player.stats.raw) {
			if (key !== "minAvailable") {
				assert.strictEqual(
					typeof players[0].stat[key],
					"number",
					`cle ${key} absente`,
				);
			}
		}

		// Points par periode : presents et coherents avec le score.
		assert.ok(t.stat.ptsQtrs.length >= g.get("numPeriods"));
		assert.strictEqual(
			t.stat.ptsQtrs.reduce((a: number, b: number) => a + b, 0),
			t.stat.pts,
		);

		// Splits de tir coherents avec les totaux (ce que fait aussi le natif).
		assert.strictEqual(
			t.stat.fg,
			t.stat.fgAtRim + t.stat.fgLowPost + t.stat.fgMidRange + t.stat.tp,
		);
		assert.strictEqual(
			t.stat.fga,
			t.stat.fgaAtRim + t.stat.fgaLowPost + t.stat.fgaMidRange + t.stat.tpa,
		);

		// Equipe = somme des joueurs (invariant du moteur natif).
		for (const key of [
			"pts",
			"fg",
			"fga",
			"tp",
			"tpa",
			"ft",
			"fta",
			"orb",
			"drb",
			"ast",
			"stl",
			"blk",
			"tov",
			"pf",
			"ba",
			"min",
		]) {
			assert.ok(
				Math.abs(t.stat[key] - sumOf(key)) < 1e-9,
				`equipe ${t.id} : ${key} != somme des joueurs`,
			);
		}

		// 5 joueurs sur le terrain pendant toute la duree du match.
		const expectedMinutes =
			numPlayersOnCourt * g.get("quarterLength") * g.get("numPeriods");
		assert.ok(
			t.stat.min >= expectedMinutes - 6,
			`minutes equipe ${t.stat.min} < ${expectedMinutes}`,
		);

		// Minutes et +/- par joueur.
		for (const p of players) {
			assert.ok(p.stat.min >= 0);
			assert.strictEqual(typeof p.stat.pm, "number");
			sumPlusMinus += p.stat.pm;
		}
	}

	// Le +/- s'equilibre entre les deux equipes.
	assert.ok(Math.abs(sumPlusMinus) < 1e-9, `+/- non nul : ${sumPlusMinus}`);
});

test("la simulation 2D est deterministe : meme graine, meme match", async () => {
	const first = await simulate(43);
	const second = await simulate(43);

	assert.deepStrictEqual(
		second.team.map((t: any) => t.stat),
		first.team.map((t: any) => t.stat),
	);
	assert.deepStrictEqual(
		second.team.map((t: any) => t.player.map((p: any) => p.stat)),
		first.team.map((t: any) => t.player.map((p: any) => p.stat)),
	);
});

test("les reglages de la ligue pilotent la simulation 2D", async () => {
	const quarterLength = g.get("quarterLength");
	g.setWithoutSavingToDB("quarterLength", 10);
	try {
		const result = await simulate(44);
		// 4 quart-temps x 10 min x 5 joueurs = 200 minutes (plus prolongations).
		const expectedMinutes =
			g.get("numPlayersOnCourt") * 10 * g.get("numPeriods");
		for (const t of result.team) {
			assert.ok(
				t.stat.min >= expectedMinutes - 6,
				`minutes equipe ${t.stat.min} : la duree de quart-temps n'est pas respectee`,
			);
			assert.ok(t.stat.ptsQtrs.length >= g.get("numPeriods"));
		}
	} finally {
		g.setWithoutSavingToDB("quarterLength", quarterLength);
	}
});

test("une blessure signalee par le moteur positionne newInjury", async () => {
	// `newInjury` est la cle lue par writePlayerStats pour appliquer la blessure
	// (duree et type restent decides par ZenGM). On force le taux de blessures
	// pour rendre le test deterministe.
	const injuryRate = g.get("injuryRate");
	g.setWithoutSavingToDB("injuryRate", injuryRate * 1000);
	try {
		const result = await simulate(45);
		const injured = result.team
			.flatMap((t: any) => t.player)
			.filter((p: any) => p.newInjury === true);

		assert.ok(injured.length > 0, "aucune blessure signalee");
		for (const p of injured) {
			assert.strictEqual(p.injured, true);
		}
	} finally {
		g.setWithoutSavingToDB("injuryRate", injuryRate);
	}
});

test("le descripteur de rejeu reconstruit le match a l'identique", async () => {
	const result = (await simulate(50)) as any;
	const replay = result.zengm2d as Zengm2dReplayDescriptor;
	assert.ok(replay, "descripteur de rejeu absent");

	// Cout de transfert : quelques Ko, pas des milliers de frames de trajectoire.
	const size = JSON.stringify(replay).length;
	assert.ok(size < 20_000, `descripteur trop gros : ${size} octets`);

	const replayed = simulateFromReplay(replay, { recordTrajectory: 6 });
	assert.strictEqual(replayed.simHash, replay.simHash);
	assert.deepStrictEqual(replayed.score, [
		result.team[0].stat.pts,
		result.team[1].stat.pts,
	]);

	// Trajectoire decimee exploitable par le rendu 2D (10 Hz de temps de jeu) :
	// 1 frame toutes les 6 ticks, avec les 5 joueurs de chaque equipe.
	assert.ok(
		(replayed.trajectory?.length ?? 0) > 20_000,
		`trajectoire trop courte : ${replayed.trajectory?.length}`,
	);
	assert.strictEqual(
		replayed.trajectory?.[0]?.players.length,
		2 * g.get("numPlayersOnCourt"),
	);
});

test("un descripteur d'une autre version de moteur est refuse", async () => {
	const result = (await simulate(51)) as any;
	const replay = {
		...result.zengm2d,
		engineVersion: "0.0.1",
	} as Zengm2dReplayDescriptor;

	assert.throws(() => simulateFromReplay(replay), /non rejouable/);
});

test("le play-by-play est fourni uniquement pour un match en direct", async () => {
	const live = await zengm2dResult({
		gid: 60,
		day: 4,
		teams: makeTeams(),
		homeCourtFactor: 1,
		neutralSite: false,
		doPlayByPlay: true,
	});

	assert.ok(Array.isArray(live.playByPlay), "play-by-play absent en direct");
	assert.strictEqual(live.playByPlay![0]!.type, "init");
	assert.ok(live.playByPlay!.length > 500);
	// Le flux est mixte : statistiques (canal `stat`) et texte.
	const types = new Set(live.playByPlay!.map((play: any) => play.type));
	assert.ok(types.has("stat"), "canal `stat` absent");
	assert.ok(types.has("fgAtRim") || types.has("tp") || types.has("missAtRim"));
	assert.ok(types.has("gameOver"));

	// Un match non regarde n'embarque pas le play-by-play (gain de memoire).
	const silent = await zengm2dResult({
		gid: 61,
		day: 4,
		teams: makeTeams(),
		homeCourtFactor: 1,
		neutralSite: false,
	});
	assert.strictEqual(silent.playByPlay, undefined);
});

/**
 * Reglage `zengm2dPolicy` : le jeu peut faire decider les equipes par le modele
 * entraine (`policy-v2`) au lieu des regles internes. Le descripteur de rejeu
 * consigne la politique REELLEMENT utilisee, sans quoi la visionneuse 2D
 * rejouerait un autre match que le box score.
 */
test("le reglage zengm2dPolicy choisit la politique et le descripteur la consigne", async () => {
	const previous = g.get("zengm2dPolicy");
	try {
		g.setWithoutSavingToDB("zengm2dPolicy", "heuristic");
		const heuristic = (await simulate(70)) as any;
		assert.strictEqual(heuristic.zengm2d.policyId, "heuristic-v1");
		assert.strictEqual(heuristic.zengm2d.policySelection, "heuristic");

		g.setWithoutSavingToDB("zengm2dPolicy", "neural");
		const neural = (await simulate(70)) as any;
		assert.strictEqual(neural.zengm2d.policyId, NEURAL_POLICY_ID);
		assert.strictEqual(neural.zengm2d.policySelection, "neural");

		// Meme graine, memes equipes : seul le decideur change, donc le match
		// change — et les deux restent reproductibles.
		assert.notStrictEqual(neural.zengm2d.simHash, heuristic.zengm2d.simHash);
		const neuralAgain = (await simulate(70)) as any;
		assert.strictEqual(neuralAgain.zengm2d.simHash, neural.zengm2d.simHash);
	} finally {
		g.setWithoutSavingToDB("zengm2dPolicy", previous);
	}
}, 30_000);

test("la visionneuse live rejoue le match du modele a l'identique", async () => {
	const previous = g.get("zengm2dPolicy");
	try {
		g.setWithoutSavingToDB("zengm2dPolicy", "neural");
		const result = (await simulate(71)) as any;
		const replay = result.zengm2d as Zengm2dReplayDescriptor;
		assert.strictEqual(replay.policySelection, "neural");

		// C'est exactement ce que fait Match2D.basketball.tsx : meme politique,
		// memes poids, meme graine -> meme `simHash`.
		const policy = await createPolicy(replay.policySelection);
		const replayed = simulateFromReplay(replay, { policy });
		assert.strictEqual(replayed.simHash, replay.simHash);
		assert.deepStrictEqual(replayed.score, [
			result.team[0].stat.pts,
			result.team[1].stat.pts,
		]);

		// Sans la politique, le rejeu retombe sur l'heuristique : c'est
		// precisement le piege que `policySelection` evite.
		const withoutPolicy = simulateFromReplay(replay);
		assert.notStrictEqual(withoutPolicy.simHash, replay.simHash);
	} finally {
		g.setWithoutSavingToDB("zengm2dPolicy", previous);
	}
}, 30_000);
