#!/usr/bin/env node
/**
 * Construit le paquet navigateur PixiJS (sans bundler) :
 *  - copie le build ESM de pixi.js depuis node_modules ;
 *  - transforme les modules zengm2d (TS -> JS par Node) ;
 *  - ecrit un manifeste verifie.
 *
 *   node tools/build-pixi.mjs
 */
import {
	mkdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
	existsSync,
	cpSync,
	statSync,
	readdirSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { stripTypeScriptTypes } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const pixiRoot = join(here, "..");
const renderRoot = join(pixiRoot, "..");
const projectRoot = join(renderRoot, "..");
const repoRoot = join(projectRoot, "..");
const out = join(pixiRoot, "demo", "dist");
const pixiPackage = join(pixiRoot, "node_modules", "pixi.js");
// Le pixi.js installe en dependance racine (pnpm add pixi.js) est aussi valide.
const fallbackPackage = join(repoRoot, "node_modules", "pixi.js");
const packageDir = existsSync(pixiPackage)
	? pixiPackage
	: existsSync(fallbackPackage)
		? fallbackPackage
		: null;
if (!existsSync(packageDir)) {
	console.error(
		"pixi.js absent : npm install --prefix render pixi.js@8 --no-save",
	);
	process.exit(1);
}

const rewrite = (code) =>
	code
		.replace(/(\bfrom\s*["'][^"']+?)\.ts(["'])/g, "$1.js$2")
		.replace(/(\bimport\s*\(\s*["'][^"']+?)\.ts(["']\s*\))/g, "$1.js$2");
// `pixi.js` est resolu par l'import map du HTML : aucune reecriture ici.

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
mkdirSync(join(out, "vendor"), { recursive: true });

const files = [];
let total = 0;
const pixiEsm = join(packageDir, "dist", "pixi.mjs");
if (!existsSync(pixiEsm)) {
	console.error("build ESM absent : " + pixiEsm);
	process.exit(1);
}
cpSync(pixiEsm, join(out, "vendor", "pixi.mjs"));
const pixiSize = statSync(pixiEsm).size;
files.push({ target: "vendor/pixi.mjs", bytes: pixiSize });
total += pixiSize;

const walk = (dir) => {
	const result = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const full = join(dir, entry.name);
		if (entry.isDirectory()) result.push(...walk(full));
		else if (entry.name.endsWith(".ts")) result.push(full);
	}
	return result;
};

const buildTree = (sourceRoot, targetRoot) => {
	for (const file of walk(sourceRoot)) {
		const rel = relative(sourceRoot, file);
		const target = join(targetRoot, rel.replace(/\.ts$/, ".js"));
		mkdirSync(dirname(target), { recursive: true });
		const code = rewrite(
			stripTypeScriptTypes(readFileSync(file, "utf8"), { mode: "strip" }),
		);
		writeFileSync(target, code);
		const size = Buffer.byteLength(code);
		files.push({ target: relative(out, target), bytes: size });
		total += size;
	}
};
// Les modules sont emis en conservant leur profondeur source (`render/pixi/src`,
// `render/src`, `engine/src`) : les imports relatifs entre arbres (`../../src/…`,
// `../../engine/src/…`) resolvent alors dans le paquet comme dans le depot.
buildTree(join(pixiRoot, "src"), join(out, "render", "pixi", "src"));
buildTree(join(renderRoot, "src"), join(out, "render", "src"));
buildTree(join(projectRoot, "engine", "src"), join(out, "engine", "src"));

const manifest = {
	schema: "zengm2d.pixi-bundle.v1",
	builtAt: new Date().toISOString(),
	pixi: JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"))
		.version,
	files,
	totalBytes: total,
};
writeFileSync(
	join(out, "manifest.json"),
	JSON.stringify(manifest, null, 2) + "\n",
);
console.log(
	`Paquet PixiJS : ${files.length} fichiers, ${(total / 1024).toFixed(0)} Ko, pixi v${manifest.pixi}`,
);

// ---------------------------------------------------------------------------
// Trajectoires de la demo (garde de version)
//
// La demo rejoue des trajectoires FIGEES : un changement de moteur les rend
// obsoletes sans que personne ne le remarque (l'incident « trajectoire 1.8.0
// servie pour un moteur 1.9.0 »). On regenere donc ici toute trajectoire dont
// le meta enregistre une autre ENGINE_VERSION.
// ---------------------------------------------------------------------------
import { execFileSync } from "node:child_process";

const engineVersion = (() => {
	const source = readFileSync(
		join(projectRoot, "engine", "src", "simulation.ts"),
		"utf8",
	);
	const match = source.match(/ENGINE_VERSION = "([^"]+)"/);
	return match ? match[1] : null;
})();

/** keyword cli --policy | label affiche | fichier cible | poids (modeles). */
const TRAJECTORY_PLAN = [
	{ policy: "heuristic", file: "trajectory.json" },
	{
		policy: "neural",
		file: "trajectory-neural.json",
		weights: join(
			projectRoot,
			"ml",
			"models",
			"policy-v6",
			"weights",
			"weights.json",
		),
	},
	{
		policy: "neural",
		policyLabel: "neural-rl",
		file: "trajectory-rl.json",
		weights: join(
			projectRoot,
			"ml",
			"models",
			"policy-rl-v4",
			"weights",
			"weights.json",
		),
	},
];

for (const plan of TRAJECTORY_PLAN) {
	const target = join(pixiRoot, "demo", plan.file);
	const metaPath = target.replace(/\.json$/, ".meta.json");
	let stale = !existsSync(target) || !existsSync(metaPath);
	if (!stale) {
		const meta = JSON.parse(readFileSync(metaPath, "utf8"));
		stale = meta.engineVersion !== engineVersion;
	}
	if (!stale) {
		continue;
	}
	if (plan.weights && !existsSync(plan.weights)) {
		console.warn(
			`trajectoire ${plan.file} saute : poids absents (${plan.weights})`,
		);
		continue;
	}
	const args = [
		join(projectRoot, "engine", "cli.ts"),
		"simulate",
		"--games",
		"1",
		"--seed-base",
		"424242",
		"--policy",
		plan.policy,
		"--trajectory",
		"6",
		"--trajectory-out",
		target,
	];
	if (plan.weights) {
		args.push("--weights", plan.weights);
	}
	console.log(`Regeneration ${plan.file} (moteur ${engineVersion})…`);
	execFileSync(process.execPath, args, {
		cwd: join(projectRoot, "engine"),
		stdio: "inherit",
	});
	writeFileSync(
		metaPath,
		JSON.stringify(
			{
				engineVersion,
				policyId: plan.policyLabel ?? plan.policy,
				seedBase: 424242,
				decimation: 6,
				generatedAt: new Date().toISOString(),
			},
			null,
			2,
		) + "\n",
	);
	console.log(`${plan.file} regenere.`);
}
