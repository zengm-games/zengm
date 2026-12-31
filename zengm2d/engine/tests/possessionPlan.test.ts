import { test } from "node:test";
import assert from "node:assert/strict";
import { Rng } from "../src/rng.ts";
import {
	PossessionMemory,
	ZONE_KEYS,
	identityForTeam,
	neutralLogFactors,
	pickZoneWithPlan,
	type ZoneKey,
} from "../src/possessionMemory.ts";
import { simulateMatch } from "../src/simulation.ts";
import { syntheticTeams } from "./fixtures.ts";

const PRIORS: Record<ZoneKey, number> = {
	threePointer: 0.355,
	atRim: 0.38,
	lowPost: 0.09,
	midRange: 0.175,
};
/** Rendement de ligue par plan, aux memes valeurs que `TUNING.planMemory.baselinePoints`. */
const BASELINE: Record<ZoneKey, number> = {
	threePointer: 1.031,
	atRim: 1.122,
	lowPost: 1.045,
	midRange: 0.909,
};

const share = (
	factors: Record<ZoneKey, number>,
	draws = 20000,
): Record<ZoneKey, number> => {
	const rng = new Rng("zengm2d:test:plan-share");
	const counts: Record<ZoneKey, number> = {
		threePointer: 0,
		atRim: 0,
		lowPost: 0,
		midRange: 0,
	};
	for (let i = 0; i < draws; i++) {
		counts[pickZoneWithPlan(rng, PRIORS, factors)] += 1;
	}
	const out: Record<ZoneKey, number> = { ...counts };
	for (const zone of ZONE_KEYS) {
		out[zone] = counts[zone] / draws;
	}
	return out;
};

test("facteurs neutres = priors de ligue, au tirage pres", () => {
	const got = share(neutralLogFactors());
	for (const zone of ZONE_KEYS) {
		assert.ok(
			Math.abs(got[zone] - PRIORS[zone]) < 0.01,
			`${zone}: ${got[zone]} vs ${PRIORS[zone]}`,
		);
	}
});

test("une preference deplace la part sans jamais creer de trou", () => {
	const got = share({
		...neutralLogFactors(),
		threePointer: 0.45,
		midRange: -0.45,
	});
	assert.ok(
		got.threePointer > PRIORS.threePointer + 0.05,
		`three ${got.threePointer}`,
	);
	// Une zone defavorisee reste jouable : supprimer une option creerait un trou
	// de calibration impossible a combler ensuite.
	assert.ok(got.midRange > 0.05 && got.lowPost > 0.05, JSON.stringify(got));
	assert.equal(Number(ZONE_KEYS.reduce((s, z) => s + got[z], 0).toFixed(6)), 1);
});

test("memoire : comparee a son propre plan, pas au melange global", () => {
	const memory = new PossessionMemory(BASELINE);
	// Le tir a trois points rapporte 1,031 pt/possession en ligue : marquer plus
	// que ca est un signal LOCAL, pas une vertu du plan.
	for (let i = 0; i < 30; i++) {
		memory.record({ zone: "threePointer", screened: false, points: 2 });
	}
	assert.ok(
		memory.zoneBias("threePointer") > 0.05,
		String(memory.zoneBias("threePointer")),
	);
	// Et a l'inverse un plan qui tient son rang ne recoit aucune prime : sans
	// cette ancre, un plan a fort rendement serait prefere par construction.
	const tenu = new PossessionMemory(BASELINE);
	for (let i = 0; i < 30; i++) {
		tenu.record({ zone: "atRim", screened: false, points: 1.122 });
	}
	assert.ok(
		Math.abs(tenu.zoneBias("atRim")) < 1e-9,
		String(tenu.zoneBias("atRim")),
	);
});

test("memoire : plafonnee, et sourde tant qu'elle n'a pas joue", () => {
	const memory = new PossessionMemory(BASELINE);
	assert.equal(memory.zoneBias("threePointer"), 0, "aucune possession jouee");
	for (let i = 0; i < 2; i++) {
		memory.record({ zone: "threePointer", screened: false, points: 3 });
	}
	const timid = memory.zoneBias("threePointer");
	for (let i = 0; i < 400; i++) {
		memory.record({ zone: "threePointer", screened: true, points: 5 });
	}
	const confirmee = memory.zoneBias("threePointer");
	assert.ok(confirmee > timid, `timide ${timid} vs confirmee ${confirmee}`);
	// Aucune suite de paniers ne transforme l'equipe en automate.
	assert.ok(confirmee <= 0.45, `depasse le plafond: ${confirmee}`);
});

test("memoire : un plan qui ne rapporte pas est delaisse, dans la meme limite", () => {
	const memory = new PossessionMemory(BASELINE);
	for (let i = 0; i < 40; i++) {
		memory.record({ zone: "midRange", screened: false, points: 0 });
	}
	const bias = memory.zoneBias("midRange");
	assert.ok(bias < -0.05, String(bias));
	assert.ok(bias >= -0.45, String(bias));
});

test("identite : stable par franchise, bornee, et differente entre franchises", () => {
	const a = identityForTeam(3, 0.12);
	assert.deepEqual(a, identityForTeam(3, 0.12), "meme tid, meme style");
	for (const zone of ZONE_KEYS) {
		assert.ok(Math.abs(a[zone]) <= 0.12, `${zone} hors borne: ${a[zone]}`);
	}
	const seen = new Set(
		[1, 2, 3, 4, 5, 6].map((tid) => JSON.stringify(identityForTeam(tid, 0.12))),
	);
	assert.equal(seen.size, 6, "deux franchises ont le meme style copie");
});

test("un match reste deterministe a graine egale, plan et journal compris", () => {
	const { home, away } = syntheticTeams(7, 60);
	const run = () => {
		const result = simulateMatch({
			seed: "zengm2d:test:plan-memoire",
			home,
			away,
			recordTrajectory: "none",
		});
		return `${result.simHash}|${JSON.stringify(result.possessionPlan)}`;
	};
	assert.equal(run(), run());
});

test("le journal de plan reste dans la bande des priors de ligue", () => {
	const counts: Record<ZoneKey, number> = {
		threePointer: 0,
		atRim: 0,
		lowPost: 0,
		midRange: 0,
	};
	let total = 0;
	for (let g = 0; g < 12; g++) {
		const { home, away } = syntheticTeams(7, 60);
		const result = simulateMatch({
			seed: `zengm2d:test:plan-band:${g}`,
			home: { ...home, tid: g },
			away,
			recordTrajectory: "none",
		});
		assert.ok(
			result.possessionPlan.length > 120,
			"journal trop court : la memoire ne tourne pas",
		);
		for (const entry of result.possessionPlan) {
			counts[entry.zone] += 1;
			total += 1;
		}
	}
	// Le plan peut preferer une option, jamais deplacer la moyenne de ligue :
	// 12 matchs ~ 2 600 possessions, ±5 pt laissent ~4 ecarts-types de bruit.
	for (const zone of ZONE_KEYS) {
		const got = (100 * counts[zone]) / total;
		assert.ok(
			Math.abs(got - 100 * PRIORS[zone]) < 5,
			`${zone}: ${got.toFixed(2)} % vs ${100 * PRIORS[zone]} %`,
		);
	}
});
