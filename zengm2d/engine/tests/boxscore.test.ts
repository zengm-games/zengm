import { test } from "node:test";
import assert from "node:assert/strict";
import { simulateMatch } from "../src/simulation.ts";
import { syntheticTeams } from "./fixtures.ts";
import { gameScore } from "../src/boxscore.ts";

const result = simulateMatch({
	seed: "zengm2d:box:9",
	...syntheticTeams(23, 62),
	recordTrajectory: "none",
});

test("les sommes joueurs egalent les statistiques d'equipe", () => {
	for (const team of result.boxScore.teams) {
		const keys = [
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
		] as const;
		for (const key of keys) {
			const sum = team.players.reduce((acc, p) => acc + (p[key] as number), 0);
			assert.equal(
				sum,
				team[key] as number,
				`${team.abbrev}.${key}: ${sum} != ${team[key]}`,
			);
		}
	}
});

test("les points sont coherents avec les tirs reussis", () => {
	for (const team of result.boxScore.teams) {
		const fromFg = (team.fg - team.tp) * 2 + team.tp * 3;
		assert.equal(
			fromFg + team.ft,
			team.pts,
			`${team.abbrev}: points incoherents`,
		);
	}
});

test("minutes : 5 x la duree jouee, prolongations comprises", () => {
	// Ce que le test garantit, c'est la comptabilite des minutes. La duree reellement
	// jouee depend du score de fin de temps reglementaire, donc de la graine : la
	// lire sur `result.overtimes` evite que la compta devienne rouge des qu'un
	// changement de loi de jeu renvoie un match en prolongation.
	const expected = 5 * (48 + 5 * result.overtimes);
	for (const team of result.boxScore.teams) {
		const total = team.players.reduce((acc, p) => acc + p.min, 0);
		assert.ok(
			Math.abs(total - expected) <= 1,
			`${team.abbrev}: ${total} minutes au lieu de ${expected}`,
		);
	}
});

test("aucun joueur ne joue plus que la duree du match", () => {
	for (const team of result.boxScore.teams) {
		for (const p of team.players) {
			assert.ok(p.min <= 53, `${p.name} a joue ${p.min} minutes`);
		}
	}
});

test("fautes eliminatories respectees", () => {
	for (const team of result.boxScore.teams) {
		for (const p of team.players) {
			assert.ok(
				p.pf <= result.config.foulOutLimit,
				`${p.name} a ${p.pf} fautes`,
			);
		}
	}
});

test("stats avancees coherentes", () => {
	for (const side of [0, 1] as const) {
		const t = result.boxScore.teams[side];
		const advanced = result.advancedStats.teams[side];
		const poss = t.fga + 0.44 * t.fta - t.orb + t.tov;
		assert.ok(
			Math.abs(advanced.poss - poss) < 0.2,
			"possessions estimees incoherentes",
		);
		assert.ok(
			advanced.ortg > 60 && advanced.ortg < 160,
			`ORtg aberrant : ${advanced.ortg}`,
		);
		assert.ok(
			advanced.pace > 70 && advanced.pace < 140,
			`pace aberrant : ${advanced.pace}`,
		);
		assert.ok(advanced.tsPct > 0.3 && advanced.tsPct < 0.75);
	}
});

test("gameScore calcule et fini", () => {
	for (const team of result.boxScore.teams) {
		for (const p of team.players) {
			assert.ok(Number.isFinite(p.gameScore));
		}
	}
	assert.ok(Number.isFinite(gameScore(result.boxScore.teams[0].players[0])));
});

test("score final = somme des periodes", () => {
	const sum: [number, number] = [0, 0];
	for (const period of result.scoreByPeriod) {
		sum[0] += period[0];
		sum[1] += period[1];
	}
	assert.deepEqual(sum, result.score);
});
