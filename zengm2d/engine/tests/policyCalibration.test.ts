import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { simulateMatch } from "../src/simulation.ts";
import { createPolicy, NEURAL_POLICY_ID } from "../src/policy/selection.ts";
import { syntheticTeams } from "./fixtures.ts";

/**
 * Contrat de NON-REGRESSION de la calibration du modele entraine.
 *
 * Mesures de reference (200 matchs, `tools/calibrate.mjs --policy neural`, moteur
 * 1.11.0 — plan de possession conditionne, 29/09/2026) :
 *   heuristic-v1     : 0/17 stats hors tolerance +/-10% (pire ecart 8,72%, poss)
 *   neural-policy-v1 : 4/17 hors tolerance — stl -26,5%, blk +24,2%, drb +11,9%,
 *                      tov -13,7%
 *
 * Historique du modele : 5/17 sous le mouvement « fatigue » (1.7.0), 7/17 en v3
 * honnete, 9/17 a la premiere mesure 60 matchs du schema v3, 4/17 sous 1.10.0
 * (blk +29,6%, fta +14,9%, pf +13,6%, drb +11,2%). A chaque changement de moteur
 * le meme constat : le nombre reste a 4 mais les stats hors bande changent —
 * 1.11.0 a rapproche fta (+5,9%) et pf (+6,3%) de la reference et eloigne blk
 * (+13,9% -> +24,2%). Le defaut persistant est `stl` : sous la defense goal-side
 * le modele ne vole presque pas, et c'est lui, plus que le niveau general, qui
 * empeche de passer le neuronal en defaut.
 *
 * Ce test ne pretend donc PAS que le modele est calibre : il verifie que ses
 * ecarts restent dans les bornes constatees (+ marge), pour qu'une mise a jour de
 * poids ou de features ne degrade pas silencieusement la fidelite des stats.
 * Apres une recalibration, resserrer ces bornes (elles documentent l'etat reel).
 */
type Reference = {
	tolerance: { meanRelative: number };
	teamPerGame: Record<string, { mean: number; sigma: number }>;
};

const references: Reference = JSON.parse(
	readFileSync(
		new URL("../../references/league-references.json", import.meta.url),
		"utf8",
	),
);

const GAMES = 30;

/**
 * Bornes par stat : valeurs MESUREES sur 200 matchs (moteur 1.11.0, policy-v4,
 * 29/09/2026) + ~3 points de marge pour le bruit du present test a 30 matchs.
 * Les stats `tpa` et `ftPct` etaient mesurees par le harnais sans etre
 * bornees ici — meme trou que `pf` puis `eFgPct` avant leur ajout.
 */
const BANDS: Record<string, number> = {
	pts: 0.1, // mesure +5,5%
	fga: 0.1, // +7,4%
	tpa: 0.1, // +0,4%
	ftPct: 0.1, // +2,8%
	fgPct: 0.1, // +2,9%
	ast: 0.1, // −1,9%
	poss: 0.1, // +7,7%
	tov: 0.17, // −13,7% : le modele perd moins de balles qu'un cinq moyen
	orb: 0.1, // +3,3%
	tpPct: 0.1, // −2,2%
	// Interceptions : sous la defense goal-side, le modele ne vole presque pas
	// (5,51 contre 7,5 en reference, soit −26,5%). C'est LE defaut qui empeche de
	// passer le neuronal en defaut, et il est mesure, pas tolere.
	stl: 0.3,
	// Rebonds defensifs : la borne suit la plus haute des deux mesures,
	// +11,9% sur les 200 matchs du harnais, +16,3% sur les 30 graines de ce test.
	drb: 0.18,
	fta: 0.1, // +5,9%
	pf: 0.1, // +6,3%
	// Contres : le modele tente plus de tirs interieurs contastes (+24,2%).
	blk: 0.28,
	// Efficacite : mesuree +3,7% (ts) et +3,4% (eFg).
	tsPct: 0.1,
	eFgPct: 0.1,
};

const statValue = (team: Record<string, number>, key: string): number => {
	switch (key) {
		case "fgPct":
			return team.fga > 0 ? team.fg / team.fga : 0;
		case "tpPct":
			return team.tpa > 0 ? team.tp / team.tpa : 0;
		case "ftPct":
			return team.fta > 0 ? team.ft / team.fta : 0;
		case "tsPct":
			return team.fga + 0.44 * team.fta > 0
				? team.pts / (2 * (team.fga + 0.44 * team.fta))
				: 0;
		case "eFgPct":
			return team.fga > 0 ? (team.fg + 0.5 * team.tp) / team.fga : 0;
		default:
			return team[key];
	}
};

test(`calibration du modele : ecarts bornes sur ${GAMES} matchs`, async () => {
	const policy = await createPolicy("neural");
	assert.equal(policy.id, NEURAL_POLICY_ID);

	const keys = Object.keys(BANDS);
	const sums: Record<string, number> = {};
	for (const key of keys) {
		sums[key] = 0;
	}
	let observations = 0;
	let fallbacks = 0;

	for (let index = 0; index < GAMES; index++) {
		const { home, away } = syntheticTeams(7, 60);
		const result = simulateMatch({
			seed: `zengm2d:policy-calibration:${index}`,
			home,
			away,
			recordTrajectory: "none",
			policy,
		});
		fallbacks += result.policyFallbacks ?? 0;
		for (const team of result.boxScore.teams) {
			for (const key of keys) {
				sums[key] += statValue(team as unknown as Record<string, number>, key);
			}
			observations++;
		}
	}

	// Aucun repli : le modele decide bien tous les matchs (0 sur 200 matchs mesures).
	assert.equal(
		fallbacks,
		0,
		"le modele est retombe sur l'heuristique en cours de match",
	);

	const report: string[] = [];
	const failures: string[] = [];
	for (const key of keys) {
		const mean = sums[key] / observations;
		const reference = references.teamPerGame[key];
		const deviation = Math.abs(mean - reference.mean) / reference.mean;
		const ok = deviation <= BANDS[key];
		if (!ok) {
			failures.push(key);
		}
		report.push(
			`${key}: ${mean.toFixed(3)} vs ${reference.mean} (${(deviation * 100).toFixed(1)}%${ok ? "" : " KO"})`,
		);
	}
	assert.deepEqual(
		failures,
		[],
		`ecart de calibration du modele au-dela des bornes documentees -> ${report.join(", ")}`,
	);
});
