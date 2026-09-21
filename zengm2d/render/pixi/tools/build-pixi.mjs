#!/usr/bin/env node
/**
 * Construit le paquet navigateur PixiJS (sans bundler) :
 *  - copie le build ESM de pixi.js depuis node_modules ;
 *  - transforme les modules zengm2d (TS -> JS par Node) ;
 *  - ecrit un manifeste verifie.
 *
 *   node tools/build-pixi.mjs
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync, cpSync, statSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { stripTypeScriptTypes } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const pixiRoot = join(here, "..");
const renderRoot = join(pixiRoot, "..");
const projectRoot = join(renderRoot, "..");
const out = join(pixiRoot, "demo", "dist");
const pixiPackage = join(pixiRoot, "node_modules", "pixi.js");
const fallbackPackage = join(projectRoot, "render", "node_modules", "pixi.js");
const packageDir = existsSync(pixiPackage) ? pixiPackage : fallbackPackage;
if (!existsSync(packageDir)) {
	console.error("pixi.js absent : npm install --prefix render pixi.js@8 --no-save");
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
		const code = rewrite(stripTypeScriptTypes(readFileSync(file, "utf8"), { mode: "strip" }));
		writeFileSync(target, code);
		const size = Buffer.byteLength(code);
		files.push({ target: relative(out, target), bytes: size });
		total += size;
	}
};
buildTree(join(pixiRoot, "src"), join(out, "pixi"));
buildTree(join(projectRoot, "engine", "src"), join(out, "engine", "src"));

const manifest = {
	schema: "zengm2d.pixi-bundle.v1",
	builtAt: new Date().toISOString(),
	pixi: JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8")).version,
	files,
	totalBytes: total,
};
writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(`Paquet PixiJS : ${files.length} fichiers, ${(total / 1024).toFixed(0)} Ko, pixi v${manifest.pixi}`);
