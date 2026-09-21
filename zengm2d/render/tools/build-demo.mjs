#!/usr/bin/env node
/**
 * Construit le paquet navigateur de la demonstration SANS dependance externe.
 *
 * Node 24 expose `module.stripTypeScriptTypes`, ce qui permet de transformer les
 * sources TypeScript en JavaScript executable par le navigateur, en preservant
 * l'arborescence relative des imports.
 *
 *   node tools/build-demo.mjs [--out demo/dist]
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { stripTypeScriptTypes } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(here, "..", ".."); // zengm2d/
const renderRoot = join(projectRoot, "render");
const outFlagIndex = process.argv.indexOf("--out");
const outRoot = outFlagIndex >= 0 ? join(process.cwd(), process.argv[outFlagIndex + 1]) : join(renderRoot, "demo", "dist");

const rewriteImports = (code) =>
	code
		.replace(/(\bfrom\s*["'][^"']+?)\.ts(["'])/g, "$1.js$2")
		.replace(/(\bimport\s*\(\s*["'][^"']+?)\.ts(["']\s*\))/g, "$1.js$2");

const walk = (dir) => {
	const out = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const full = join(dir, entry.name);
		if (entry.isDirectory()) {
			out.push(...walk(full));
		} else if (entry.name.endsWith(".ts")) {
			out.push(full);
		}
	}
	return out;
};

const build = (sourceRoot, targetRoot) => {
	const files = [];
	for (const file of walk(sourceRoot)) {
		const rel = relative(sourceRoot, file);
		const target = join(targetRoot, rel.replace(/\.ts$/, ".js"));
		mkdirSync(dirname(target), { recursive: true });
		const code = rewriteImports(stripTypeScriptTypes(readFileSync(file, "utf8"), { mode: "strip" }));
		writeFileSync(target, code);
		files.push({ source: relative(projectRoot, file), target: relative(outRoot, target), bytes: statSync(target).size });
	}
	return files;
};

rmSync(outRoot, { recursive: true, force: true });
mkdirSync(outRoot, { recursive: true });
const engineFiles = build(join(projectRoot, "engine", "src"), join(outRoot, "engine", "src"));
const renderFiles = build(join(renderRoot, "src"), join(outRoot, "render", "src"));
const manifest = {
	schema: "zengm2d.demo-bundle.v1",
	builtAt: new Date().toISOString(),
	node: process.version,
	bundler: "node:module.stripTypeScriptTypes (sans dependance)",
	files: [...engineFiles, ...renderFiles],
	totalBytes: [...engineFiles, ...renderFiles].reduce((sum, file) => sum + file.bytes, 0),
};
writeFileSync(join(outRoot, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Paquet navigateur ecrit dans ${outRoot}`);
console.log(`Fichiers : ${manifest.files.length} (moteur ${engineFiles.length}, rendu ${renderFiles.length})`);
console.log(`Taille totale : ${(manifest.totalBytes / 1024).toFixed(1)} Ko`);
