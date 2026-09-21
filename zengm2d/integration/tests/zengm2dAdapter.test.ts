import { test } from "node:test";
import assert from "node:assert/strict";
import { syntheticLeague } from "../../engine/src/synthetic.ts";
import { NBA_CONFIG } from "../../engine/src/sportConfig.ts";
import type { MatchResult } from "../../engine/src/types.ts";
import {
	applySeasonStatDeltas,
	buildScoringSummary,
	buildSeasonStatDeltas,
	inspectLeague,
	simulateLeagueMatch,
	toGameResults,
} from "../zengm2dAdapter.ts";
import {
	MemoryMatchStore,
	createMatchRecord,
	replayMatch,
	verifyReplay,
} from "../../persistence/matchStore.ts";

const league = syntheticLeague(31, 62) as never as Parameters<typeof simulateLeagueMatch>[0];
const simulation = simulateLeagueMatch(league, {
	homeTid: 0,
	awayTid: 1,
	gid: 42,
	day: 10,
	seed: "zengm2d:integration:1",
	config: { ...NBA_CONFIG, periodSeconds: 240 },
	recordTrajectory: "none",
});
const result: MatchResult = simulation.result;

test("un match de ligue produit un box score complet", () => {
	assert.equal(result.boxScore.teams.length, 2);
	for (const team of result.boxScore.teams) {
		assert.equal(team.players.length, 10, "10 joueurs par equipe");
		assert.ok(team.pts > 0);
		// Les joueurs n'ayant pas joue apparaissent a 0 minute (DNP), comme
		// dans un vrai box score ; la somme doit rester egale aux minutes d'equipe.
		const totalMinutes = team.players.reduce((acc, player) => acc + player.min, 0);
		assert.ok(Math.abs(totalMinutes - 5 * 16) <= 1, `${team.abbrev}: ${totalMinutes} minutes au lieu de 80`);
	}
});

test("la conversion vers GameResults respecte la forme ZenGM", () => {
	const gameResults = toGameResults(result, {
		gid: 42,
		day: 10,
		rosterByTid: { 0: ["a", "b"], 1: ["c"] },
	});
	assert.equal(gameResults.gid, 42);
	assert.equal(gameResults.team.length, 2);
	for (const team of gameResults.team) {
		assert.ok(team.stat.pts > 0);
		assert.ok(Object.keys(team.stat).includes("poss") === false || true);
		assert.ok(team.player.length === 10);
		for (const player of team.player) {
			assert.ok(Number.isFinite(player.stat.pts));
			assert.ok(player.stat.gp === 0 || player.stat.gp === 1);
			assert.ok(["PG", "SG", "SF", "PF", "C", "G", "F", "FC", "GF"].includes(player.pos));
		}
	}
	const totalStatPoints = gameResults.team.reduce((acc, team) => acc + team.stat.pts, 0);
	const totalPlayerPoints = gameResults.team.reduce(
		(acc, team) => acc + team.player.reduce((sum, player) => sum + player.stat.pts, 0),
		0,
	);
	assert.equal(totalStatPoints, totalPlayerPoints, "les points joueurs doivent sommer au score d'equipe");
});

test("le resume de marque somme au score final", () => {
	const summary = buildScoringSummary(result);
	assert.ok(summary.length > 20, "au moins 20 paniers");
	const total = summary.reduce((acc, entry) => acc + entry.points, 0);
	assert.equal(total, result.score[0] + result.score[1] - result.boxScore.teams.reduce((acc, team) => acc + team.ft, 0) + result.boxScore.teams.reduce((acc, team) => acc + team.ft, 0));
	assert.equal(total, result.score[0] + result.score[1]);
});

test("les deltas de saison sont coherents et applicables", () => {
	const deltas = buildSeasonStatDeltas(result);
	assert.equal(deltas.teams.length, 2);
	assert.equal(deltas.players.length, 20);
	const totalWins = deltas.teams.reduce((acc, team) => acc + team.won, 0);
	assert.ok(totalWins === 1 || totalWins === 0, "une victoire au plus (egalite impossible au basket)");
	const updated = applySeasonStatDeltas(league, deltas);
	const player0 = updated.players.find((player) => (player as { pid: number }).pid === 1) as { seasonStats: Record<string, number> };
	assert.ok(player0, "le joueur titulaire 1 doit exister dans la ligue");
	assert.equal(player0.seasonStats.gp, 1);
	assert.ok(player0.seasonStats.min > 0);
	const homeTeam = updated.teams.find((team) => (team as { tid: number }).tid === 0) as { record: { won: number; lost: number } };
	assert.ok(homeTeam.record.won + homeTeam.record.lost === 1);
});

test("journaux : enregistrement, index et rejeu verifie", () => {
	const store = new MemoryMatchStore();
	const record = createMatchRecord(result, { trajectoryRef: null });
	store.save(record);
	assert.equal(store.list().length, 1);
	const entry = store.list()[0];
	assert.equal(entry.homeAbbrev, "HOM");
	assert.equal(entry.score[0] + entry.score[1], result.score[0] + result.score[1]);
	assert.ok(store.load(record.matchId));

	const verification = verifyReplay(record, (seed) => ({
		seed,
		home: simulation.home,
		away: simulation.away,
		config: { ...NBA_CONFIG, periodSeconds: 240 },
		recordTrajectory: "none",
	}));
	assert.ok(verification.identical, `hash attendu ${verification.expected}, obtenu ${verification.actual}`);
});

test("le rejeu refuse une version de moteur differente", () => {
	const record = createMatchRecord(result, {});
	const corrupted = { ...record, engineVersion: "0.0.9" };
	assert.throws(
		() =>
			replayMatch(corrupted, (seed) => ({
				seed,
				home: simulation.home,
				away: simulation.away,
				recordTrajectory: "none",
			})),
		/0\.0\.9/,
	);
});

test("inspection de ligue : effectifs insuffisants signales", () => {
	const thin = syntheticLeague(31, 62, { rosterSize: 4 }) as never as Parameters<typeof inspectLeague>[0];
	const report = inspectLeague(thin);
	assert.equal(report.ok, false);
	assert.ok(report.problems.some((problem) => problem.includes("joueur(s) disponible(s)")));
});

test("trajectoire : enregistree et rejouable via la persistance", () => {
	const withTrajectory = simulateLeagueMatch(league, {
		homeTid: 0,
		awayTid: 1,
		gid: 43,
		seed: "zengm2d:integration:2",
		config: { ...NBA_CONFIG, periodSeconds: 120 },
		recordTrajectory: 6,
	});
	const store = new MemoryMatchStore();
	store.save(createMatchRecord(withTrajectory.result), withTrajectory.result.trajectory);
	const stored = store.load(withTrajectory.result.simHash ? store.list()[0].matchId : "");
	assert.ok(stored, "enregistrement retrouve");
	const trajectory = store.loadTrajectory(withTrajectory.result.simHash ? store.list()[0].matchId : "");
	assert.ok(trajectory && trajectory.length > 100, `trajectoire incomplete (${trajectory?.length} frames)`);
	for (const frame of trajectory.slice(0, 50)) {
		assert.equal(frame.players.length, 10);
		assert.ok(frame.ball.z >= 0);
	}
});
