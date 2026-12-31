import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { simulateMatch } from "../src/simulation.ts";
import { syntheticTeams } from "./fixtures.ts";

type Reference = {
	tolerance: { meanRelative: number };
	teamPerGame: Record<string, { mean: number; sigma: number }>;
};

const references: Reference = JSON.parse(
	readFileSync(new URL("../../references/league-references.json", import.meta.url), "utf8"),
);

const GAMES = 60;

const statValue = (team: Record<string, number>, key: string): number => {
	switch (key) {
		case "fgPct":
			return team.fga > 0 ? team.fg / team.fga : 0;
		case "tpPct":
			return team.tpa > 0 ? team.tp / team.tpa : 0;
		case "ftPct":
			return team.fta > 0 ? team.ft / team.fta : 0;
		case "tsPct":
			return team.fga + 0.44 * team.fta > 0 ? team.pts / (2 * (team.fga + 0.44 * team.fta)) : 0;
		case "eFgPct":
			return team.fga > 0 ? (team.fg + 0.5 * team.tp) / team.fga : 0;
		default:
			return team[key];
	}
};

test(`realisme : moyennes dans la tolerance sur ${GAMES} matchs`, () => {
	const keys = Object.keys(references.teamPerGame);
	const sums: Record<string, number> = {};
	for (const key of keys) {
		sums[key] = 0;
	}
	let observations = 0;
	for (let index = 0; index < GAMES; index++) {
		const { home, away } = syntheticTeams(7, 60);
		const result = simulateMatch({
			seed: `zengm2d:realism:${index}`,
			home,
			away,
			recordTrajectory: "none",
		});
		for (const team of result.boxScore.teams) {
			for (const key of keys) {
				sums[key] += statValue(team as unknown as Record<string, number>, key);
			}
			observations++;
		}
	}
	const failures: string[] = [];
	const report: string[] = [];
	for (const key of keys) {
		const mean = sums[key] / observations;
		const reference = references.teamPerGame[key];
		const deviation = Math.abs(mean - reference.mean) / reference.mean;
		const ok = deviation <= references.tolerance.meanRelative;
		if (!ok) {
			failures.push(key);
		}
		report.push(
			`${key}: ${mean.toFixed(3)} vs ${reference.mean} (${(deviation * 100).toFixed(1)}%${ok ? "" : " KO"})`,
		);
	}
	assert.deepEqual(failures, [], `statistiques hors tolerance -> ${report.join(", ")}`);
});
