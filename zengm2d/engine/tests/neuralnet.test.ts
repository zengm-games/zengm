import { test } from "node:test";
import assert from "node:assert/strict";
import { NeuralNet, type NeuralNetJson } from "../src/neuralNet.ts";
import { ACTIONS, buildFeatureVector, FEATURE_COUNT } from "../src/features.ts";

const makeNet = (): NeuralNetJson => ({
	schema: "zengm2d.nn.v1",
	name: "test-net",
	version: "0.0.1",
	datasetId: "unit",
	inputSize: 2,
	outputSize: 2,
	featureSchema: "test",
	layers: [
		{
			weights: [
				[1, 0],
				[0, 1],
			],
			bias: [-0.5, -0.5],
			activation: "relu",
		},
		{
			weights: [
				[1, 0],
				[0, 1],
			],
			bias: [0, 0],
			activation: "softmax",
		},
	],
});

test("propagation avant : relu puis softmax", () => {
	const net = NeuralNet.fromJson(makeNet());
	const out = net.forward([1, 0]);
	assert.equal(out.length, 2);
	assert.ok(Math.abs(out[0] - 0.6224593312) < 1e-6, `sortie ${out[0]}`);
	assert.ok(Math.abs(out[1] - 0.3775406688) < 1e-6);
	assert.equal(net.argmax([1, 0]), 0);
	assert.equal(net.argmax([0, 1]), 1);
});

test("sortie lineaire conserve la somme des entrees", () => {
	const net = NeuralNet.fromJson({
		...makeNet(),
		layers: [{ weights: [[1, 1]], bias: [0], activation: "linear" }],
		outputSize: 1,
	});
	assert.deepEqual(net.forward([0.25, 0.75]), [1]);
});

test("erreurs de dimension et de schema", () => {
	const net = NeuralNet.fromJson(makeNet());
	assert.throws(() => net.forward([1, 2, 3]), /taille/);
	assert.throws(() =>
		NeuralNet.fromJson({ ...makeNet(), schema: "autre" as "zengm2d.nn.v1" }),
	);
	assert.throws(() => NeuralNet.fromJson({ ...makeNet(), layers: [] }));
});

test("vecteur de features : taille et bornes", () => {
	const attrs = {
		height: 2,
		speed: 60,
		jumping: 60,
		endurance: 60,
		insideShooting: 60,
		freeThrow: 60,
		midShooting: 60,
		threeShooting: 60,
		offenseIQ: 60,
		defenseIQ: 60,
		rebounding: 60,
		passing: 60,
		defense: 60,
		blocking: 60,
		stealing: 60,
		fouling: 40,
	};
	const players = [];
	for (let i = 0; i < 10; i++) {
		players.push({
			pid: i + 1,
			team: (i < 5 ? 0 : 1) as 0 | 1,
			x: 5 + i,
			y: 3 + (i % 5),
			vx: 1,
			vy: -1,
			attrs,
			stamina: 80,
		});
	}
	const features = buildFeatureVector({
		players,
		ball: { x: 10, y: 7, z: 1, holderId: 1 },
		hoop: { x: 27, y: 7.5 },
		opponentHoop: { x: 1.5, y: 7.5 },
		shotClock: 12,
		period: 2,
		clockRemaining: 300,
		scoreDiff: -5,
		possession: 0,
		defendersInPaint: 2,
		openShotQuality: 0.5,
		possessionElapsed: 6,
		plannedShotAt: 14,
		cfg: {
			sport: "basketball",
			name: "test",
			ticksPerSecond: 60,
			dt: 1 / 60,
			numPeriods: 4,
			periodSeconds: 720,
			overtimeSeconds: 300,
			maxOvertimes: 10,
			shotClock: 24,
			shotClockOffensiveRebound: 14,
			foulOutLimit: 6,
			teamFoulsForPenalty: 5,
			threePointRadius: 7.24,
			courtLength: 28.65,
			courtWidth: 15.24,
			timeScale: 8,
			numPlayersOnCourt: 5,
		},
	});
	assert.equal(features.length, FEATURE_COUNT);
	// Schema v3 : 10 joueurs x 13 (stamina courante ajoutee) + contexte 14, et le
	// PASS est eclate en 4 actions PASS_TO_0..3 (13 actions au total).
	assert.equal(features.length, 144);
	assert.ok(Number.isFinite(features[142]), "possessionElapsed manquant");
	assert.ok(Number.isFinite(features[143]), "plannedShotAt manquant");
	// La stamina courante est la 13e feature joueur (schema v3).
	assert.equal(features[12], 0.8, "stamina dynamique absente du vecteur");
	for (const value of features) {
		assert.ok(
			Number.isFinite(value),
			"valeur non finie dans le vecteur de features",
		);
		assert.ok(
			value >= -1.0000001 && value <= 1.0000001,
			`valeur hors bornes : ${value}`,
		);
	}
	assert.equal(ACTIONS.length, 13);
});
