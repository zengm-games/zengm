#!/usr/bin/env node
/**
 * Produit le journal des matchs pour l'ecran d'historique (spec section 13).
 *   node tools/export-history.mjs [--games 6] [--with-trajectory]
 */
import { FileMatchStore } from "../../persistence/nodeStore.ts";
import { syntheticLeague } from "../../engine/src/synthetic.ts";
import { leagueToMatchInputs } from "../../engine/src/adapter.ts";
import { MatchSimulation } from "../../engine/src/simulation.ts";
import { NBA_CONFIG } from "../../engine/src/sportConfig.ts";
import { createMatchRecord } from "../../persistence/matchStore.ts";
import { NeuralNet } from "../../engine/src/neuralNet.ts";
import { NeuralPolicy } from "../../engine/src/policy/neural.ts";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const readArg = (name, fallback) => {
	const index = args.indexOf(`--${name}`);
	if (index === -1) return fallback;
	const value = args[index + 1];
	return value && !value.startsWith("--") ? value : true;
};
const games = Number(readArg("games", 6));
const withTrajectory = Boolean(readArg("with-trajectory", false));
const store = new FileMatchStore(join(process.cwd(), "..", "persistence", "data", "records"));

const league = syntheticLeague(7, 62);
const { home, away } = leagueToMatchInputs(league, 0, 1);
const weightsPath = join(process.cwd(), "..", "ml", "models", "policy-v1", "weights", "weights.json");
const useNeural = readArg("policy", "neural") === "neural" && existsSync(weightsPath);
const policy = useNeural
	? new NeuralPolicy({ net: NeuralNet.fromJson(JSON.parse(readFileSync(weightsPath, "utf8"))), version: "shipped" })
	: undefined;

for (let index = 0; index < games; index++) {
	const simulation = new MatchSimulation({
		seed: `zengm2d:history:${index}`,
		home,
		away,
		config: NBA_CONFIG,
		policy,
		recordTrajectory: withTrajectory ? 12 : "none",
		league: { lid: 1, season: 2026, gid: 100 + index, day: 20 + index },
		modelVersion: useNeural ? "policy-v1" : "none",
	});
	const result = simulation.run();
	store.save(createMatchRecord(result), result.trajectory);
	console.log(
		`#${index} ${result.boxScore.teams[0].abbrev} ${result.score[0]}-${result.score[1]} ${result.boxScore.teams[1].abbrev} — ${result.policyId} — ${result.simHash.slice(0, 26)}…`,
	);
}
console.log(`Journal : ${store.list().length} matchs dans ${store.dir}`);
