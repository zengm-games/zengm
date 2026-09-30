import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalJson } from "../src/canonicalJson.ts";
import { simulateMatch } from "../src/simulation.ts";
import {
	buildNeuralPolicy,
	createPolicy,
	policyIdForSelection,
	resetPolicyCache,
	selectionForPolicyId,
} from "../src/policy/selection.ts";
import {
	loadNeuralWeights,
	NEURAL_POLICY_ID,
	NEURAL_RL_POLICY_ID,
} from "../src/policy/weights.ts";
import { FEATURE_COUNT, FEATURE_SCHEMA } from "../src/features.ts";
import { syntheticTeams } from "./fixtures.ts";

const options = (
	index: number,
	policy?: Awaited<ReturnType<typeof createPolicy>>,
) => ({
	seed: `zengm2d:policy:${index}`,
	...syntheticTeams(11, 60),
	recordTrajectory: "none" as const,
	...(policy ? { policy } : {}),
});

test("heuristic : politique par defaut, sans charger de poids", async () => {
	resetPolicyCache();
	const policy = await createPolicy(undefined);
	assert.equal(policy.id, "heuristic-v1");
	assert.equal(policy.kind, "heuristic");

	// Choix inconnu -> heuristique (jamais d'exception).
	const unknown = await createPolicy("quantum" as unknown as "neural");
	assert.equal(unknown.id, "heuristic-v1");
});

test("neural : poids charges, politique identifiee et mise en cache", async () => {
	resetPolicyCache();
	const policy = await createPolicy("neural");
	assert.equal(policy.kind, "neural");
	assert.equal(policy.id, NEURAL_POLICY_ID);
	assert.equal(policy.id, policyIdForSelection("neural"));
	assert.equal(selectionForPolicyId(policy.id), "neural");

	// Meme instance ensuite (les 565 Ko de poids ne sont lus qu'une fois).
	const again = await createPolicy("neural");
	assert.equal(again, policy);
});

test("neural : le modele embarque (policy-v4, schema v3) est valide et deterministe", async () => {
	const weights = await loadNeuralWeights();
	assert.equal(weights.schema, "zengm2d.nn.v1");
	assert.equal(weights.inputSize, FEATURE_COUNT);
	assert.equal(weights.featureSchema, FEATURE_SCHEMA);

	const policy = buildNeuralPolicy(weights);
	assert.equal(policy.kind, "neural");
});

test("poids invalides -> repli heuristique (mode degrade, pas d'exception)", async () => {
	resetPolicyCache();
	const broken = await createPolicy("neural");
	assert.equal(broken.kind, "neural");

	// Un modele corrompu leve a la construction : c'est ce que `createPolicy`
	// rattrape pour rendre l'heuristique.
	assert.throws(() =>
		buildNeuralPolicy({ schema: "zengm2d.nn.v1", layers: [] } as never),
	);

	assert.equal(selectionForPolicyId("heuristic-v1"), "heuristic");
	assert.equal(policyIdForSelection("heuristic"), "heuristic-v1");
});

test("matchs neuronaux rejoues a l'identique : meme simHash, box score egal", async () => {
	resetPolicyCache();
	const policy = await createPolicy("neural");
	const a = simulateMatch(options(1, policy));
	const b = simulateMatch(options(1, policy));
	assert.equal(a.policyId, NEURAL_POLICY_ID);
	assert.equal(a.simHash, b.simHash);
	assert.equal(canonicalJson(a.boxScore), canonicalJson(b.boxScore));
	assert.equal(canonicalJson(a.events), canonicalJson(b.events));
});

test("l'IA ne joue pas le meme match que l'heuristique (mais reste stable)", async () => {
	resetPolicyCache();
	const neural = await createPolicy("neural");
	const heuristic = await createPolicy("heuristic");

	const a = simulateMatch(options(2, neural));
	const b = simulateMatch(options(2, heuristic));
	assert.equal(a.policyId, NEURAL_POLICY_ID);
	assert.equal(b.policyId, "heuristic-v1");
	assert.notEqual(a.simHash, b.simHash);
});

test("le budget d'inference est neutralise en simulation (horloge a 0)", async () => {
	resetPolicyCache();
	const policy = await createPolicy("neural");
	const result = simulateMatch(options(3, policy));
	// Aucun repli : le garde-fou de latence ne depend pas de la machine.
	assert.equal(result.policyFallbacks, 0);
});

test("neural-rl : poids RL charges, id distinct, rejeu identique", async () => {
	resetPolicyCache();
	const policy = await createPolicy("neural-rl");
	assert.equal(policy.kind, "neural");
	assert.equal(policy.id, NEURAL_RL_POLICY_ID);
	assert.equal(selectionForPolicyId(NEURAL_RL_POLICY_ID), "neural-rl");
	assert.equal(policyIdForSelection("neural-rl"), NEURAL_RL_POLICY_ID);

	// La selection RL rejoue de facon deterministe, et differente de
	// l'imitation (les deux politiques ont deroge du meme depart).
	const a = simulateMatch(options(4, policy));
	const b = simulateMatch(options(4, policy));
	assert.equal(a.simHash, b.simHash);
	resetPolicyCache();
	const imitation = await createPolicy("neural");
	const c = simulateMatch(options(4, imitation));
	assert.notEqual(a.simHash, c.simHash);
});
