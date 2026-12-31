#!/usr/bin/env node
/**
 * Reference cinematique d'une version du moteur (phase 0 du plan realisme).
 *
 * Enchaine, en une commande, ce que les rapports faisaient a la main :
 *   1. calibration statistique (200 matchs par defaut) -> `<prefix>-calibration-<policy>.json`
 *   2. trajectoires de `<games>` matchs (decimees par `--trajectory`, 2 par defaut)
 *   3. agregation cinematique cote moteur          -> `<prefix>-kinematique-moteur.json`
 *   4. comparaison au reference SportVU            -> `<prefix>-kinematique-compare.json`
 *   5. porte cinematique (15 clauses)              -> `<prefix>-kinematique-gate.txt`
 *
 *   node tools/kinematic-baseline.mjs [--games 6] [--trajectory 2] [--policy heuristic]
 *                                     [--calibration-games 200] [--out-prefix reports/baseline-<version>]
 *                                     [--real reports/kinematique-reel.json] [--keep-traj]
 *
 * Sortie 1 si la porte cinematique est rouge (ou une etape en echec). Le dossier
 * des trajectoires temporaires est supprime sauf `--keep-traj`.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ENGINE_VERSION } from "../src/simulation.ts";

const engineDir = dirname(dirname(fileURLToPath(import.meta.url)));
const root = dirname(engineDir); // zengm2d/

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const value = (name, fallback) => {
	const index = args.indexOf(`--${name}`);
	return index === -1 ? fallback : args[index + 1];
};
const num = (name, fallback) => {
	const parsed = Number(value(name, fallback));
	return Number.isFinite(parsed) ? parsed : fallback;
};

const games = num("games", 6);
const trajectory = num("trajectory", 2);
const policy = value("policy", "heuristic");
const calibrationGames = num("calibration-games", 200);
const real = resolve(root, value("real", "reports/kinematique-reel.json"));
const outPrefix = resolve(
	root,
	value("out-prefix", `reports/baseline-${ENGINE_VERSION}`),
);
const keepTraj = flag("keep-traj");

const python = existsSync(join(root, "ml/.venv/bin/python"))
	? join(root, "ml/.venv/bin/python")
	: "python3";

const run = (label, command, commandArgs, options = {}) => {
	const result = spawnSync(command, commandArgs, {
		cwd: options.cwd ?? root,
		encoding: "utf8",
		maxBuffer: 64 * 1024 * 1024,
	});
	if (result.stdout) {
		process.stdout.write(result.stdout);
	}
	if (result.stderr) {
		process.stderr.write(result.stderr);
	}
	if (result.status !== 0 && !options.allowFail) {
		throw new Error(`${label} : code ${result.status}`);
	}
	return result;
};

if (!existsSync(real)) {
	console.error(`reference reelle absente : ${real}`);
	process.exit(1);
}

console.log(`Reference cinematique zengm2d ${ENGINE_VERSION}`);
console.log(`  sortie : ${outPrefix}-*`);

// 1. Calibration statistique
if (calibrationGames > 0) {
	const calibrationOut = `${outPrefix}-calibration-${policy}.json`;
	const result = run(
		"calibration",
		process.execPath,
		[
			join(engineDir, "tools/calibrate.mjs"),
			"--games",
			String(calibrationGames),
			"--policy",
			policy,
			"--json",
		],
		{ cwd: engineDir },
	);
	writeFileSync(calibrationOut, result.stdout);
	console.log(`\nEcrit : ${calibrationOut}`);
}

// 2. Trajectoires du moteur
const trajDir = mkdtempSync(join(tmpdir(), "zengm2d-kin-"));
const trajOut = join(trajDir, "eng.json");
run(
	"simulate",
	process.execPath,
	[
		join(engineDir, "cli.ts"),
		"simulate",
		"--games",
		String(games),
		"--trajectory",
		String(trajectory),
		"--policy",
		policy,
		"--trajectory-out",
		trajOut,
	],
	{ cwd: engineDir },
);

// 3. Agregation cinematique
const engineKin = `${outPrefix}-kinematique-moteur.json`;
run("ingest engine", python, [
	join(root, "ml/tracking/ingest.py"),
	"engine",
	"--glob",
	join(trajDir, "eng-*.json"),
	"--out",
	engineKin,
]);

// 4. Comparaison au reel
const compareOut = `${outPrefix}-kinematique-compare.json`;
run("compare", python, [
	join(root, "ml/tracking/ingest.py"),
	"compare",
	"--real",
	real,
	"--engine",
	engineKin,
	"--out",
	compareOut,
]);

// 5. Porte cinematique (sortie 1 si une clause est franchie)
const gateOut = `${outPrefix}-kinematique-gate.txt`;
const gate = run(
	"gate",
	python,
	[
		join(root, "ml/tracking/ingest.py"),
		"gate",
		"--real",
		real,
		"--engine",
		engineKin,
	],
	{ allowFail: true },
);
writeFileSync(gateOut, `${gate.stdout ?? ""}${gate.stderr ?? ""}`);
console.log(`\nEcrit : ${gateOut}`);

if (!keepTraj) {
	rmSync(trajDir, { recursive: true, force: true });
} else {
	console.log(`Trajectoires conservees : ${trajDir}`);
}

process.exitCode = gate.status === 0 ? 0 : 1;
