import { test } from "node:test";
import assert from "node:assert/strict";
import { Rng } from "../src/rng.ts";

test("meme graine => meme sequence", () => {
	const a = new Rng("zengm2d:1");
	const b = new Rng("zengm2d:1");
	for (let i = 0; i < 100; i++) {
		assert.equal(a.next(), b.next());
	}
});

test("graines differentes => sequences differentes", () => {
	const a = new Rng("zengm2d:1");
	const b = new Rng("zengm2d:2");
	let differences = 0;
	for (let i = 0; i < 50; i++) {
		if (a.next() !== b.next()) {
			differences++;
		}
	}
	assert.ok(differences > 40, `trop peu de differences : ${differences}`);
});

test("un canal nomme est stable meme si le parent est consomme entre-temps", () => {
	const a = new Rng("seed");
	const channelA = new Rng("seed");
	const first = [];
	const c1 = channelA.channel("shot", 5, 3);
	for (let i = 0; i < 5; i++) {
		first.push(c1.next());
	}

	const parent = new Rng("seed");
	const c2 = parent.channel("shot", 5, 3);
	for (let i = 0; i < 50; i++) {
		parent.next();
	}
	const second = [];
	for (let i = 0; i < 5; i++) {
		second.push(c2.next());
	}
	assert.deepEqual(first, second);
	assert.notDeepEqual(first, [0, 0, 0, 0, 0]);
	void a;
});

test("gauss : moyenne et ecart-type conformes", () => {
	const rng = new Rng("stats");
	let sum = 0;
	let sumSq = 0;
	const n = 20000;
	for (let i = 0; i < n; i++) {
		const v = rng.gauss(0, 1);
		sum += v;
		sumSq += v * v;
	}
	const mean = sum / n;
	const sigma = Math.sqrt(sumSq / n - mean * mean);
	assert.ok(Math.abs(mean) < 0.05, `moyenne ${mean}`);
	assert.ok(sigma > 0.9 && sigma < 1.1, `sigma ${sigma}`);
});

test("truncGauss respecte les bornes", () => {
	const rng = new Rng("bounds");
	for (let i = 0; i < 2000; i++) {
		const v = rng.truncGauss(10, 8, 4, 12);
		assert.ok(v >= 4 && v <= 12, `valeur hors bornes : ${v}`);
	}
});

test("int et bool respectent leurs bornes", () => {
	const rng = new Rng("int");
	for (let i = 0; i < 500; i++) {
		const v = rng.int(3, 7);
		assert.ok(Number.isInteger(v) && v >= 3 && v <= 7);
	}
	assert.equal(rng.bool(0), false);
	assert.equal(rng.bool(1), true);
});
