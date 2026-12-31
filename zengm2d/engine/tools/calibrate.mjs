#!/usr/bin/env node
/**
 * Harnais de calibration (spec section 15) : compare les distributions du
 * moteur aux references de `references/league-references.json`.
 *
 *   node tools/calibrate.mjs [--games 200] [--seed-base 1000] [--policy heuristic|neural]
 *
 * `--policy neural` mesure la calibration du modele entraine (policy-v2) : c'est
 * la mesure qui decide si l'IA peut devenir le decideur par defaut du gameplay.
 * `--weights <chemin>` mesure un modele candidat sans l'installer : la garde de
 * schema de `buildNeuralPolicy` s'applique quand meme, un candidat entraine sur
 * un autre agencement de features tombe au lieu de mentir silencieusement.
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MatchSimulation } from "../src/simulation.ts";
import { buildNeuralPolicy, createPolicy } from "../src/policy/selection.ts";
import { syntheticTeams } from "../src/synthetic.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));

const args = process.argv.slice(2);
const readArg = (name, fallback) => {
	const index = args.indexOf(`--${name}`);
	if (index === -1) {
		return fallback;
	}
	const value = Number(args[index + 1]);
	return Number.isFinite(value) ? value : fallback;
};
const readStrArg = (name, fallback) => {
	const index = args.indexOf(`--${name}`);
	const value = index === -1 ? undefined : args[index + 1];
	return value === undefined || value.startsWith("--") ? fallback : value;
};

const games = readArg("games", 200);
const seedBase = readArg("seed-base", 1000);
const policySelection = readStrArg("policy", "heuristic");
const weightsPath = readStrArg("weights", null);
const policy = weightsPath
	? (() => {
			const payload = JSON.parse(readFileSync(resolve(weightsPath), "utf8"));
			return buildNeuralPolicy(
				payload,
				`${payload.name ?? "candidat"}@${payload.version ?? "?"}`,
			);
		})()
	: await createPolicy(policySelection);
const references = JSON.parse(
	readFileSync(
		join(__dirname, "..", "..", "references", "league-references.json"),
		"utf8",
	),
);

const keys = Object.keys(references.teamPerGame);
const sums = {};
const squares = {};
for (const key of keys) {
	sums[key] = 0;
	squares[key] = 0;
}

const pct = (v) => (v === null || v === undefined || Number.isNaN(v) ? 0 : v);

const statValue = (t, key) => {
	switch (key) {
		case "fgPct":
			return t.fga > 0 ? t.fg / t.fga : 0;
		case "tpPct":
			return t.tpa > 0 ? t.tp / t.tpa : 0;
		case "ftPct":
			return t.fta > 0 ? t.ft / t.fta : 0;
		case "tsPct":
			return t.fga + 0.44 * t.fta > 0
				? t.pts / (2 * (t.fga + 0.44 * t.fta))
				: 0;
		case "eFgPct":
			return t.fga > 0 ? (t.fg + 0.5 * t.tp) / t.fga : 0;
		default:
			return t[key];
	}
};

const started = Date.now();
const perGameTime = [];
const scoreSamples = [];
const otCount = { total: 0 };
let policyFallbacks = 0;
for (let g = 0; g < games; g++) {
	const { home, away } = syntheticTeams(7, 60);
	const t0 = process.hrtime.bigint();
	const sim = new MatchSimulation({
		seed: `zengm2d:${seedBase}:${g}`,
		home,
		away,
		recordTrajectory: "none",
		policy,
	});
	const result = sim.run();
	policyFallbacks += result.policyFallbacks ?? 0;
	perGameTime.push(Number(process.hrtime.bigint() - t0) / 1e6);
	otCount.total += result.overtimes > 0 ? 1 : 0;
	scoreSamples.push(
		Math.abs(result.score[0] - result.score[1]) > 0
			? Math.abs(result.score[0] - result.score[1])
			: 0,
	);
	for (const team of result.advancedStats.teams.length === 2
		? [result.boxScore.teams[0], result.boxScore.teams[1]]
		: []) {
		void team;
	}
	for (const t of [result.boxScore.teams[0], result.boxScore.teams[1]]) {
		for (const key of keys) {
			const value = statValue(t, key);
			sums[key] += value;
			squares[key] += value * value;
		}
	}
}

const samplesPerKey = games * 2;
const rows = [];
let failures = 0;
const tolerance = references.tolerance?.meanRelative ?? 0.1;
for (const key of keys) {
	const mean = sums[key] / samplesPerKey;
	const variance = Math.max(0, squares[key] / samplesPerKey - mean * mean);
	const sigma = Math.sqrt(variance);
	const ref = references.teamPerGame[key];
	const dev = ref.mean !== 0 ? Math.abs(mean - ref.mean) / ref.mean : 0;
	const ok = dev <= tolerance;
	if (!ok) {
		failures++;
	}
	const sigmaDev =
		ref.sigma !== 0 ? Math.abs(sigma - ref.sigma) / ref.sigma : 0;
	rows.push({
		stat: key,
		engineMean: Number(mean.toFixed(4)),
		refMean: ref.mean,
		devPct: Number((dev * 100).toFixed(2)),
		engineSigma: Number(sigma.toFixed(4)),
		refSigma: ref.sigma,
		sigmaDevPct: Number((sigmaDev * 100).toFixed(1)),
		ok,
	});
}

perGameTime.sort((a, b) => a - b);
const median = perGameTime[Math.floor(perGameTime.length / 2)];
const report = {
	schema: "zengm2d.calibration.v1",
	games,
	samplesPerKey,
	tolerance,
	failures,
	policy: {
		selection: policySelection,
		id: policy.id,
		kind: policy.kind,
		fallbacks: policyFallbacks,
	},
	medianSimMs: Number(median.toFixed(2)),
	maxSimMs: Number(perGameTime[perGameTime.length - 1].toFixed(2)),
	generatedAt: new Date().toISOString(),
	nodeVersion: process.version,
	machine: {
		platform: process.platform,
		arch: process.arch,
		cpus: (await import("node:os")).cpus()[0]?.model ?? "unknown",
		totalMemGb:
			Math.round(((await import("node:os")).totalmem() / 1024 ** 3) * 10) / 10,
	},
	rows,
};

if (args.includes("--json")) {
	process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} else {
	const pad = (v, n) => String(v).padEnd(n);
	console.log(
		`Calibration zengm2d — ${games} matchs (${samplesPerKey} observations), tolerance +/-${(tolerance * 100).toFixed(1)}%`,
	);
	console.log(
		`Politique : ${policy.id} (${policy.kind}), replis : ${policyFallbacks}`,
	);
	console.log(
		`${pad("stat", 10)}${pad("moteur", 10)}${pad("reference", 10)}${pad("ecart", 9)}${pad("sigma moteur", 14)}${pad("sigma ref", 11)}etat`,
	);
	for (const row of rows) {
		console.log(
			`${pad(row.stat, 10)}${pad(row.engineMean, 10)}${pad(row.refMean, 10)}${pad(`${row.devPct}%`, 9)}${pad(row.engineSigma, 14)}${pad(row.refSigma, 11)}${row.ok ? "OK" : "HORS TOLERANCE"}`,
		);
	}
	console.log(
		`\nTemps median par match : ${report.medianSimMs} ms (max ${report.maxSimMs} ms)`,
	);
	console.log(`Echecs : ${failures}`);
	console.log(
		`Duree totale du harnais : ${((Date.now() - started) / 1000).toFixed(1)} s`,
	);
}

if (failures > 0) {
	process.exitCode = 1;
}
void pct;
