import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { canonicalJson } from "../src/canonicalJson.ts";
import { simulateMatch } from "../src/simulation.ts";
import { syntheticTeams } from "./fixtures.ts";

const baseOptions = (index: number, seedBase: number) => ({
	seed: `zengm2d:${seedBase}:${index}`,
	...syntheticTeams(7, 60),
	recordTrajectory: "none" as const,
});

test("20 matchs rejoues a l'identique : meme simHash", () => {
	for (let i = 0; i < 20; i++) {
		const a = simulateMatch(baseOptions(i, 1000));
		const b = simulateMatch(baseOptions(i, 1000));
		assert.equal(a.simHash, b.simHash, `match ${i} : hash divergent`);
		assert.deepEqual(a.score, b.score);
		assert.equal(a.events.length, b.events.length);
	}
});

test("comparaison bit a bit du play-by-play et du box score", () => {
	const a = simulateMatch(baseOptions(3, 4242));
	const b = simulateMatch(baseOptions(3, 4242));
	assert.equal(canonicalJson(a.events), canonicalJson(b.events));
	assert.equal(canonicalJson(a.boxScore), canonicalJson(b.boxScore));
	assert.equal(canonicalJson(a.advancedStats), canonicalJson(b.advancedStats));
});

test("des graines differentes produisent des matchs differents", () => {
	const hashes = new Set<string>();
	for (let i = 0; i < 10; i++) {
		hashes.add(simulateMatch(baseOptions(i, 1000)).simHash);
	}
	assert.equal(hashes.size, 10, "collision de hash entre matchs differents");
});

test("le rendu ne peut pas influencer la simulation : trajectoire identique", () => {
	const a = simulateMatch({ ...baseOptions(5, 777), recordTrajectory: "full" });
	const b = simulateMatch({ ...baseOptions(5, 777), recordTrajectory: "none" });
	assert.equal(a.simHash, b.simHash);
	assert.ok(a.trajectory && a.trajectory.length > 0);
	assert.equal(b.trajectory, undefined);
});

/** Retire commentaires et chaines pour ne tester que le code execute. */
const stripNonCode = (content: string): string =>
	content
		.replace(/\/\*[\s\S]*?\*\//g, " ")
		.replace(/\/\/[^\n]*/g, " ")
		.replace(/"(?:[^"\\]|\\.)*"/g, '""')
		.replace(/'(?:[^'\\]|\\.)*'/g, "''")
		.replace(/`(?:[^`\\]|\\.)*`/g, "``");

test("aucune API non deterministe dans engine/src", () => {
	const forbidden = [/Math\.random/, /Date\.now/, /new Date\(/, /performance\.now/, /process\.hrtime/];
	const root = new URL("../src", import.meta.url).pathname;
	const walk = (dir: string): string[] => {
		const entries = readdirSync(dir, { withFileTypes: true });
		const files: string[] = [];
		for (const entry of entries) {
			const full = join(dir, entry.name);
			if (entry.isDirectory()) {
				files.push(...walk(full));
			} else if (entry.name.endsWith(".ts")) {
				files.push(full);
			}
		}
		return files;
	};
	const files = walk(root);
	assert.ok(files.length >= 15, `seulement ${files.length} fichiers inspectes`);
	for (const file of files) {
		const content = stripNonCode(readFileSync(file, "utf8"));
		for (const pattern of forbidden) {
			assert.ok(!pattern.test(content), `${file} utilise ${pattern}`);
		}
	}
});
