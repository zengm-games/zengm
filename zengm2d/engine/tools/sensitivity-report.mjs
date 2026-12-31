#!/usr/bin/env node
// Aggrege les JSON de tools/sensitivity.mjs en une table de deltas vs baseline.
import { readdirSync, readFileSync } from "node:fs";
import { ZENGM_RATINGS_ORDER } from "/Users/mac/projects/games/zengm/zengm2d/engine/src/attributes.ts";

const dir = process.argv[2] ?? "/tmp/sens";
const files = readdirSync(dir).filter(
	(f) => f.startsWith("sens-") && f.endsWith(".json"),
);
const runs = files.map((f) => JSON.parse(readFileSync(`${dir}/${f}`, "utf8")));

const HOME_KEYS = [
	"pts",
	"fga",
	"tpa",
	"fta",
	"fgPct",
	"tpPct",
	"ftPct",
	"ast",
	"stl",
	"blk",
	"tov",
	"tovPct",
	"orb",
	"drb",
	"pSd",
	"pTopShare",
];
const AWAY_KEYS = ["pts", "tovPct", "fgPct"];

const stat = (run, side, level, key) => run[level][side][key];
const N = runs[0]?.games ?? 1;

// SE(difference) = sqrt(SE_base^2 + SE_var^2), non apparie donc conservateur.
const seDiff = (b, v) => Math.sqrt((b.sd ** 2 + v.sd ** 2) / N);

const cell = (b, v) => {
	const d = v.mean - b.mean;
	const sig = Math.abs(d) > 2 * seDiff(b, v);
	const pct = b.mean !== 0 ? (d / b.mean) * 100 : 0;
	const txt = `${d >= 0 ? "+" : ""}${pct.toFixed(1)}%`;
	return `${txt.padStart(8)}${sig ? "" : "~"}`;
};

const row = (run, level, side, keys) =>
	keys
		.map((k) => cell(stat(run, side, "baseline", k), stat(run, side, level, k)))
		.join("");

console.log(
	`Sensibilite zengm2d — ${N} matchs apparies par config, ~ = sous 2 SE (bruit)`,
);
console.log(
	`baseline: roster synthetique overall 60, variant = 1 rating a 20 ou 90 sur les 10 joueurs domicile\n`,
);

for (const [level, label] of [
	["low", "rating 20 (domicile)"],
	["high", "rating 90 (domicile)"],
]) {
	console.log(`### ${label} — stats DOMICILE`);
	console.log(
		`          ${HOME_KEYS.map((k) => k.slice(0, 8).padStart(9)).join("")}`,
	);
	for (const name of ZENGM_RATINGS_ORDER) {
		const run = runs.find((r) => r.rating === name);
		if (!run) continue;
		console.log(`${name.padEnd(10)}${row(run, level, "home", HOME_KEYS)}`);
	}
	console.log(`\n### ${label} — stats ADVERSAIRE (effet defensif)`);
	console.log(
		`          ${AWAY_KEYS.map((k) => k.slice(0, 8).padStart(9)).join("")}`,
	);
	for (const name of ZENGM_RATINGS_ORDER) {
		const run = runs.find((r) => r.rating === name);
		if (!run) continue;
		console.log(`${name.padEnd(10)}${row(run, level, "away", AWAY_KEYS)}`);
	}
	console.log("");
}

console.log("### Valeurs absolues baseline (par match, domicile)");
const base = runs[0].baseline.home;
console.log(HOME_KEYS.map((k) => `${k}=${base[k].mean.toFixed(3)}`).join("  "));
