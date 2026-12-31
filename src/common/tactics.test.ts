import { test } from "vitest";
import { normalizeTeamTactics, parseTacticBoardDrawings } from "./tactics.ts";

test("parseTacticBoardDrawings accepte un schema exporte et rejette le reste", () => {
	const exported = JSON.stringify({
		schema: "zengm2d.tactic.v1",
		name: "Spain PnR",
		drawings: [
			{
				id: "d1",
				kind: "fleche",
				arrow: "passe",
				team: 0,
				points: [
					{ x: 5, y: 7 },
					{ x: 12, y: 7 },
				],
			},
		],
	});
	const parsed = parseTacticBoardDrawings(exported);
	if (!parsed.ok) {
		throw new Error(parsed.error);
	}
	if (parsed.name !== "Spain PnR" || parsed.drawings.length !== 1) {
		throw new Error("extraction incorrecte");
	}
	if (parseTacticBoardDrawings("pas du json").ok) {
		throw new Error("JSON invalide accepte");
	}
	if (parseTacticBoardDrawings(JSON.stringify({ drawings: [] })).ok) {
		throw new Error("schema vide accepte");
	}
	if (
		parseTacticBoardDrawings(JSON.stringify({ schema: "autre", drawings: [] }))
			.ok
	) {
		throw new Error("schema inconnu accepte");
	}
});

test("normalizeTeamTactics nettoie les dessins et conserve la structure", () => {
	const normalized = normalizeTeamTactics({
		drawings: [
			{ kind: "zone", team: 1, x: 1, y: 2, w: 3, h: 4 },
			{ kind: "zone", team: 0, x: "x", y: 0, w: 1, h: 1 } as any,
			{ kind: "texte", team: null, text: "post up" },
		],
		offense: { tempo: 60 },
	});
	if (normalized.drawings?.length !== 2) {
		throw new Error(`dessins attendus 2, recu ${normalized.drawings?.length}`);
	}
	if (normalized.offense?.tempo !== 60) {
		throw new Error("tempo perdu");
	}
});

test("normalizeTeamTactics conserve et borne les regles de plan de match", () => {
	const normalized = normalizeTeamTactics({
		plans: [
			{
				when: { periodMin: 2, periodMax: 2, scoreDiffMin: 1 },
				offense: { activeSet: "Pick and Roll", zone: "atRim", tempo: 80 },
				defense: { coverage: { drop: 1, switch: 100, ice: 1 } },
			},
			{
				when: { periodMin: 4, periodMax: 4 },
				offense: { activeSet: null },
			},
		],
	});
	if (normalized.plans?.length !== 2) {
		throw new Error("regles perdues");
	}
	if (normalized.plans![0]!.offense?.activeSet !== "Pick and Roll") {
		throw new Error("systeme resolu perdu");
	}
	if (normalized.plans![1]!.offense?.activeSet !== null) {
		throw new Error("systeme null perdu");
	}
	if (normalized.plans![0]!.defense?.coverage?.switch !== 100) {
		throw new Error("couverture de regle perdue");
	}
});
