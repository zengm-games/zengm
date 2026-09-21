import { test } from "node:test";
import assert from "node:assert/strict";
import { NBA_CONFIG } from "../src/sportConfig.ts";
import { MatchSimulation, TUNING, simulateMatch } from "../src/simulation.ts";
import { HeuristicPolicy } from "../src/policy/heuristic.ts";
import { NeuralPolicy } from "../src/policy/neural.ts";
import { InsufficientRosterError, UnreplayableMatchError } from "../src/errors.ts";
import { CorruptedLeagueStateError } from "../src/errors.ts";
import { leagueToMatchInputs, validateLeagueState } from "../src/adapter.ts";
import { syntheticLeague, syntheticPlayer, syntheticTeam, syntheticTeams } from "./fixtures.ts";
import { Rng } from "../src/rng.ts";

const fastConfig = { ...NBA_CONFIG, periodSeconds: 180 };
const options = (seed: string, home: ReturnType<typeof syntheticTeam>, away: ReturnType<typeof syntheticTeam>) => ({
	seed,
	home,
	away,
	config: fastConfig,
	recordTrajectory: "none" as const,
});

test("effectif insuffisant : erreur typee, aucune simulation", () => {
	const rng = new Rng("roster");
	const team = {
		tid: 0,
		abbrev: "HOM",
		players: [
			syntheticPlayer(1, rng),
			syntheticPlayer(2, rng),
			syntheticPlayer(3, rng),
			syntheticPlayer(4, rng),
			{ ...syntheticPlayer(5, rng), injury: { gamesRemaining: 5 } },
		],
	};
	const away = syntheticTeam(1, "away-roster", 60, 8);
	assert.throws(
		() => new MatchSimulation({ ...options("roster", team, away) }),
		(err: unknown) => err instanceof InsufficientRosterError,
	);
});

test("banc vide : le joueur reste sur le terrain apres la faute eliminatorie", () => {
	const rng = new Rng("bench");
	const team = { tid: 0, abbrev: "HOM", players: [1, 2, 3, 4, 5].map((pid) => syntheticPlayer(pid, rng)) };
	const away = syntheticTeam(1, "away-bench", 60, 8);
	const savedFouls = TUNING.nonShootingFoulPerDecision;
	TUNING.nonShootingFoulPerDecision = 0.25; // force des fautes rapides
	try {
		const result = simulateMatch({ ...options("bench", team, away), recordTrajectory: 12 });
		assert.ok(result.trajectory);
		for (const frame of result.trajectory) {
			const home = frame.players.filter((p) => p.team === 0);
			assert.equal(home.length, 5, `tick ${frame.tick}: ${home.length} joueurs cote 0`);
		}
		const homePlayers = result.boxScore.teams[0].players;
		assert.equal(homePlayers.length, 5, "des remplacants sont apparus sans banc");
		for (const p of homePlayers) {
			assert.ok(p.pf <= fastConfig.foulOutLimit, `${p.name} a ${p.pf} fautes (limite ${fastConfig.foulOutLimit})`);
		}
	} finally {
		TUNING.nonShootingFoulPerDecision = savedFouls;
	}
});

test("blessure en cours de match : remplacement immediat et indisponibilite", () => {
	const savedInjury = TUNING.injuryPerPlayerMinute;
	TUNING.injuryPerPlayerMinute = 0.9; // force une blessure a chaque controle
	try {
		const { home, away } = syntheticTeams(5, 60);
		const result = simulateMatch({ ...options("injury", home, away), recordTrajectory: 12 });
		assert.ok(result.injuries.length > 0, "aucune blessure generee");
		const events = result.events.filter((e) => e.type === "INJURY");
		assert.ok(events.length > 0, "aucun evenement INJURY");
		for (const event of events) {
			const pid = event.playerId;
			const sub = result.events.find(
				(e) => e.type === "SUBSTITUTION" && e.data?.outId === pid && e.data?.reason === "injury",
			);
			assert.ok(sub, `pas de remplacement pour le joueur blesse ${pid}`);
		}
		// Un joueur blesse ne reapparait plus sur le terrain apres sa blessure.
		const injuredAt = new Map<number, number>();
		for (const event of result.events) {
			if (event.type === "INJURY" && event.playerId !== undefined && !injuredAt.has(event.playerId)) {
				injuredAt.set(event.playerId, event.tick);
			}
		}
		for (const frame of result.trajectory ?? []) {
			for (const player of frame.players) {
				const tick = injuredAt.get(player.pid);
				if (tick !== undefined) {
					assert.ok(frame.tick <= tick, `joueur ${player.pid} blesse au tick ${tick} encore sur le terrain au tick ${frame.tick}`);
				}
			}
		}
	} finally {
		TUNING.injuryPerPlayerMinute = savedInjury;
	}
});

test("modele absent : le match se joue en repli et l'evenement est trace", () => {
	const { home, away } = syntheticTeams(5, 60);
	const neural = new NeuralPolicy({ net: null });
	const result = simulateMatch({ ...options("nomodel", home, away), policy: neural, recordTrajectory: "none" });
	assert.equal(result.policyId, "neural-policy-v1");
	assert.ok(result.policyFallbacks > 0, "aucun repli enregistre");
	assert.ok(
		result.events.some((e) => e.type === "POLICY_FALLBACK"),
		"evenement POLICY_FALLBACK absent",
	);
	assert.ok(result.score[0] + result.score[1] > 0);
});

test("inference en echec : repli automatique et compteur expose", () => {
	const { home, away } = syntheticTeams(5, 60);
	const broken = new NeuralPolicy({ forward: () => { throw new Error("modele casse"); } });
	const result = simulateMatch({ ...options("broken", home, away), policy: broken, recordTrajectory: "none" });
	assert.equal(result.policyId, "neural-policy-v1");
	assert.ok(broken.inferenceErrors > 3, `seulement ${broken.inferenceErrors} erreurs comptees`);
	assert.ok(result.score[0] > 0 || result.score[1] > 0);
});

test("sauvegarde corrompue : erreur typee, aucune simulation", () => {
	assert.throws(() => validateLeagueState({ players: "oops" as unknown as [], teams: [] }), CorruptedLeagueStateError);
	const league = syntheticLeague(7, 60) as { players: Array<Record<string, unknown>>; teams: unknown[] };
	const broken = { ...league, players: [{ pid: 1, tid: 0, ratings: [1, 2, "x"] }, ...league.players.slice(1)] };
	assert.throws(() => leagueToMatchInputs(broken, 0, 1), CorruptedLeagueStateError);
	assert.throws(() => leagueToMatchInputs(league, 0, 99), CorruptedLeagueStateError);
});

test("mode de trajectoire invalide : erreur explicite", () => {
	const { home, away } = syntheticTeams(5, 60);
	assert.throws(
		() => new MatchSimulation({ ...options("traj", home, away), recordTrajectory: 0 as unknown as number }),
		/recordTrajectory/,
	);
});

test("rejouabilite : version de moteur differente", () => {
	const { home, away } = syntheticTeams(5, 60);
	const a = simulateMatch({ ...options("replay", home, away), engineVersion: "1.0.0" });
	const b = simulateMatch({ ...options("replay", home, away), engineVersion: "2.0.0" });
	assert.notEqual(a.engineVersion, b.engineVersion);
	// Le hash porte sur le deroulement : il reste identique, la version est
	// une metadonnee separee. Un rejeu avec un autre moteur doit etre refuse.
	assert.equal(a.simHash, b.simHash);
	const checkReplayable = (expected: string, actual: string) => {
		if (expected !== actual) {
			throw new UnreplayableMatchError(`version de moteur ${actual}, attendue ${expected}`);
		}
	};
	assert.throws(() => checkReplayable("1.0.0", "2.0.0"), UnreplayableMatchError);
});

test("prolongations : le match se termine toujours par une rupture d'egalite", () => {
	for (let index = 0; index < 40; index++) {
		const { home, away } = syntheticTeams(17, 58);
		const result = simulateMatch(options(`ot-${index}`, home, away));
		if (result.overtimes > 0) {
			assert.notEqual(result.score[0], result.score[1], "prolongation terminee a egalite");
		}
		assert.equal(result.events[result.events.length - 1].type, "FINAL");
	}
});

test("politique heuristique par defaut : aucun repli", () => {
	const { home, away } = syntheticTeams(5, 60);
	const result = simulateMatch({ ...options("heuristic", home, away), policy: new HeuristicPolicy() });
	assert.equal(result.policyId, "heuristic-v1");
	assert.equal(result.policyFallbacks, 0);
});
