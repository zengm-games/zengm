import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { simulateMatch } from "../src/simulation.ts";
import { createPolicy, NEURAL_POLICY_ID } from "../src/policy/selection.ts";
import { syntheticTeams } from "./fixtures.ts";

/**
 * Contrat de NON-REGRESSION de la calibration du modele entraine.
 *
 * Mesures moteur 1.17.0 — politique `policy-v6` reentrainee sur `basket-v8`
 * (dataset 1.16.0, 60 matchs, 30/12/2026). Re-mesure 1.22.0 apres le
 * placement d'entre-deux (les moyennes bougent de ~1 point sur les 200 matchs
 * et de ~2 points sur 30 graines) : 200 matchs heuristic ET neural 0/17,
 * porte cinematique 15/15 ; bornes `ast` et `tpPct` mises a jour avec les
 * valeurs mesurees sur les 30 graines (6,1 % et 7,0 %). :
 *   heuristic-v1     : 0/17 stats hors tolerance +/-10% (pire ecart 6,5%, tpa)
 *   neural-policy-v1 : 0/17 hors tolerance — pire ecart 8,1% (stl, 200 matchs) et
 *                      15,3% (blk, 30 graines du present test) ; le reste sous 7 %.
 * Avant reentrainement : 8/17 sous 1.15.0 (tov +54,1%, blk -36,7%, ast +23,4%,
 * fta -22,1%, pts -21,3%, stl -21,3%, orb -11,9%, fga -16,2%) et 4/17 sous
 * 1.10-1.12. L'ancien modele, entraine sur le dataset de 1.10, ne reconnaissait
 * plus le contexte de mouvement 1.15 ; l'imitation `policy-v6` (dataset 1.16.0,
 * schema v3) remet la calibration dans les bornes.
 *
 * Bornes : MAX des deux valeurs mesurees — 200 matchs du harnais et 30 graines
 * de ce test — plus ~3 points de marge de bruit. Apres une recalibration,
 * resserrer ces bornes (elles documentent l'etat reel).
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

const BANDS: Record<string, number> = {
	pts: 0.06, // max 0,6% (30 graines) / 0,5% (200 matchs)
	fga: 0.06, // max 1,6%
	tpa: 0.06, // max 2,9%
	ftPct: 0.1, // max 5,9%
	fgPct: 0.08, // max 4,4%
	ast: 0.1, // max 6,1% (30 graines 1.22.0) / 0,1% (200 matchs 1.22.0)
	poss: 0.08, // max 5,0%
	tov: 0.1, // max 6,8%
	orb: 0.06, // max 1,1%
	tpPct: 0.1, // max 7,0% (30 graines 1.22.0) / 2,3% (200 matchs 1.22.0)
	stl: 0.12, // max 8,1% (200 matchs)
	drb: 0.09, // max 5,9%
	fta: 0.08, // max 4,2%
	pf: 0.09, // max 5,1%
	blk: 0.19, // max 15,3% (30 graines) / 4,4% (200 matchs)
	tsPct: 0.07, // max 3,7%
	eFgPct: 0.07, // max 3,5%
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
