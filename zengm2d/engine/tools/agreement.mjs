#!/usr/bin/env node
/**
 * Accord en jeu : a quelle frequence le modele rejoue-t-il la decision de
 * l'heuristique SUR LES ETATS QU'IL VISITE LUI-MEME.
 *
 * L'exactitude d'imitation d'un `metrics.json` est mesuree sur les etats visits
 * par l'heuristique ; elle ne dit rien du comportement en match, et les deux
 * peuvent diverger (mesure 2026-09-29 : un modele a 0,44 d'exactitude et 0,67
 * d'accord en jeu jouait AUSSI BIEN que l'incombant, tandis que le round DAgger,
 * meilleur accord en jeu de tous, jouait le pire — son etalement sur SHOOT_THREE
 * etait a 4 %). C'est l'indicateur qui rend visible une degenerescence locale
 * noyee dans la moyenne.
 *
 *   node engine/cli.ts generate-dataset --games 8 --seed-base 91000 --stride 1 \
 *       --out /tmp/agree.jsonl --rollout-policy neural --weights <poids> --label heuristic
 *   node engine/tools/agreement.mjs /tmp/agree.jsonl
 *
 * Les categories les moins frequentes sont signalees : un accord global haut cache
 * un effondrement sur une action rare (le tir a trois points, par exemple).
 */
import { readFileSync } from "node:fs";

const path = process.argv[2];
if (!path) {
	console.error("usage: agreement.mjs <dataset.jsonl> [--json]");
	process.exit(1);
}

const byAction = new Map();
let total = 0;
let agree = 0;
let labelled = 0;

for (const line of readFileSync(path, "utf8").split("\n")) {
	if (!line.trim()) {
		continue;
	}
	const sample = JSON.parse(line);
	labelled += 1;
	if (!Array.isArray(sample.label)) {
		continue;
	}
	const reference = sample.label.indexOf(1);
	if (reference < 0) {
		continue;
	}
	const matches = reference === sample.takenIndex;
	total += 1;
	if (matches) {
		agree += 1;
	}
	const bucket = byAction.get(sample.takenAction) ?? { n: 0, agree: 0 };
	bucket.n += 1;
	if (matches) {
		bucket.agree += 1;
	}
	byAction.set(sample.takenAction, bucket);
}

const categories = [...byAction.entries()]
	.map(([action, bucket]) => ({
		action,
		echantillons: bucket.n,
		accord: Number((bucket.agree / bucket.n).toFixed(4)),
	}))
	.sort((a, b) => b.echantillons - a.echantillons);

const overall = Number((agree / total).toFixed(4));

if (process.argv.includes("--json")) {
	process.stdout.write(
		`${JSON.stringify({ schema: "zengm2d.agreement.v1", path, total, overall, categories }, null, 2)}\n`,
	);
} else {
	const pad = (v, n) => String(v).padEnd(n);
	console.log(`Accord en jeu ${path}`);
	console.log(`echantillons etiquetes : ${labelled}, comparables : ${total}`);
	console.log(`ACCORD GLOBAL : ${(overall * 100).toFixed(1)} %`);
	console.log(`${pad("action", 18)}${pad("echantillons", 14)}accord`);
	for (const row of categories) {
		console.log(
			`${pad(row.action, 18)}${pad(row.echantillons, 14)}${(row.accord * 100).toFixed(0)} %`,
		);
	}
	const rare = categories.filter(
		(row) => row.echantillons >= 200 && row.echantillons / total < 0.05,
	);
	for (const row of rare) {
		if (row.accord < overall - 0.15) {
			console.log(
				`alerte : ${row.action} (${row.echantillons} echantillons) a ${(row.accord * 100).toFixed(0)} % — ${((overall - row.accord) * 100).toFixed(0)} pt sous l'accord global`,
			);
		}
	}
}
