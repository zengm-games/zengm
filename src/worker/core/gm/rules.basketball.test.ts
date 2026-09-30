import { assert, test } from "vitest";
import type { LayaGmContext } from "../../../common/layaGm.ts";
import {
	businessViolations,
	rulesDecision,
	validateLayaDecisionCore,
	InvalidLayaDecisionError,
} from "./rules.basketball.ts";

/**
 * Fixture de parite : contextes et baselines generes par le backend regles
 * Python (zengm2d/gm/evaluate.py, reports/gm-eval.json). Le port TypeScript
 * doit produire EXACTEMENT les memes decisions.
 */
const PARITY_FIXTURE: {
	scenario: string;
	context: LayaGmContext;
	baseline: ReturnType<typeof rulesDecision>;
}[] = [
	{
		scenario: "contender_riche",
		context: {
			schema: "zengm2d.gm-context.v1",
			teamId: 0,
			abbrev: "WIN",
			record: { wins: 50, losses: 18 },
			winPct: 0.7353,
			gamesLeft: 14,
			finances: {
				capSpace: 12000.0,
				payroll: 148000.0,
				luxuryTaxLine: 168000.0,
				overTax: false,
			},
			roster: {
				size: 14,
				avgAge: 27.0,
				coreAge: 27.8,
				starOvr: 70.0,
				injuredCount: 0,
				draftPicksNext: 2,
			},
			phase: "regular",
			seed: 0,
		},
		baseline: {
			strategy: "contend",
			tradeFocus: "star",
			capMove: "extend_core",
			rotation: "win_now",
		},
	},
	{
		scenario: "contender_pauvre",
		context: {
			schema: "zengm2d.gm-context.v1",
			teamId: 1,
			abbrev: "PVD",
			record: { wins: 46, losses: 22 },
			winPct: 0.6765,
			gamesLeft: 14,
			finances: {
				capSpace: -9000.0,
				payroll: 175000.0,
				luxuryTaxLine: 168000.0,
				overTax: true,
			},
			roster: {
				size: 13,
				avgAge: 29.5,
				coreAge: 30.6,
				starOvr: 66.0,
				injuredCount: 2,
				draftPicksNext: 0,
			},
			phase: "regular",
			seed: 0,
		},
		baseline: {
			strategy: "contend",
			tradeFocus: "depth",
			capMove: "stand_pat",
			rotation: "win_now",
		},
	},
	{
		scenario: "reconstruction_jeune",
		context: {
			schema: "zengm2d.gm-context.v1",
			teamId: 2,
			abbrev: "REB",
			record: { wins: 12, losses: 58 },
			winPct: 0.1714,
			gamesLeft: 12,
			finances: {
				capSpace: 34000.0,
				payroll: 92000.0,
				luxuryTaxLine: 168000.0,
				overTax: false,
			},
			roster: {
				size: 13,
				avgAge: 21.8,
				coreAge: 22.5,
				starOvr: 54.0,
				injuredCount: 1,
				draftPicksNext: 7,
			},
			phase: "regular",
			seed: 0,
		},
		baseline: {
			strategy: "rebuild",
			tradeFocus: "picks",
			capMove: "stand_pat",
			rotation: "develop_youth",
		},
	},
	{
		scenario: "effectif_decime",
		context: {
			schema: "zengm2d.gm-context.v1",
			teamId: 3,
			abbrev: "DEP",
			record: { wins: 28, losses: 40 },
			winPct: 0.4118,
			gamesLeft: 14,
			finances: {
				capSpace: 2000.0,
				payroll: 160000.0,
				luxuryTaxLine: 168000.0,
				overTax: false,
			},
			roster: {
				size: 7,
				avgAge: 28.2,
				coreAge: 29.0,
				starOvr: 62.0,
				injuredCount: 4,
				draftPicksNext: 1,
			},
			phase: "regular",
			seed: 0,
		},
		baseline: {
			strategy: "retool",
			tradeFocus: "depth",
			capMove: "extend_core",
			rotation: "develop_youth",
		},
	},
	{
		scenario: "fin_de_saison_mediane",
		context: {
			schema: "zengm2d.gm-context.v1",
			teamId: 4,
			abbrev: "MED",
			record: { wins: 34, losses: 34 },
			winPct: 0.5,
			gamesLeft: 14,
			finances: {
				capSpace: 6000.0,
				payroll: 152000.0,
				luxuryTaxLine: 168000.0,
				overTax: false,
			},
			roster: {
				size: 14,
				avgAge: 26.4,
				coreAge: 27.1,
				starOvr: 61.0,
				injuredCount: 1,
				draftPicksNext: 3,
			},
			phase: "regular",
			seed: 0,
		},
		baseline: {
			strategy: "retool",
			tradeFocus: "picks",
			capMove: "extend_core",
			rotation: "win_now",
		},
	},
];

test("port TS des regles : parite avec le backend Python sur les 5 scenarios", () => {
	for (const { scenario, context, baseline } of PARITY_FIXTURE) {
		assert.deepEqual(
			rulesDecision(context),
			baseline,
			`divergence sur le scenario ${scenario}`,
		);
	}
});

test("validation de decision : rejet de toute valeur hors des choix fermes", () => {
	assert.deepEqual(validateLayaDecisionCore(PARITY_FIXTURE[0]!.baseline), {
		strategy: "contend",
		tradeFocus: "star",
		capMove: "extend_core",
		rotation: "win_now",
	});

	assert.throws(
		() => validateLayaDecisionCore({ strategy: "win" }),
		InvalidLayaDecisionError,
	);
	assert.throws(
		() =>
			validateLayaDecisionCore({ strategy: "contend", tradeFocus: "banana" }),
		InvalidLayaDecisionError,
	);
	assert.throws(() => validateLayaDecisionCore(null), InvalidLayaDecisionError);
	assert.throws(
		() => validateLayaDecisionCore("contend"),
		InvalidLayaDecisionError,
	);
});

test("garde-fou metier : decisions destructrices detectees", () => {
	const ctx = PARITY_FIXTURE[0]!.context; // winPct 0.735, overTax false

	assert.deepEqual(businessViolations(ctx, rulesDecision(ctx)), []);
	assert.deepEqual(
		businessViolations(ctx, {
			strategy: "rebuild",
			tradeFocus: "star",
			capMove: "extend_core",
			rotation: "win_now",
		}),
		["rebuild with a 74% win rate"],
	);

	const poor = PARITY_FIXTURE[1]!.context; // overTax, winPct 0.677
	assert.deepEqual(
		businessViolations(poor, {
			strategy: "retool",
			tradeFocus: "none",
			capMove: "extend_core",
			rotation: "win_now",
		}),
		[],
	);

	const depleted = PARITY_FIXTURE[3]!.context; // 4 blesses
	assert.deepEqual(
		businessViolations(depleted, {
			strategy: "retool",
			tradeFocus: "depth",
			capMove: "stand_pat",
			rotation: "win_now",
		}),
		["depleted roster (4 injured) but rotation win_now"],
	);
});
