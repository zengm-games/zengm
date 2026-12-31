import { test } from "vitest";
import { autoTacticsForRoster, type AutoTacticsPlayer } from "./autoTactics.ts";
import {
	normalizeTeamTactics,
	resolveTeamTactics,
} from "../../../common/tactics.ts";

const roster: AutoTacticsPlayer[] = [
	{
		pid: 1,
		pos: "PG",
		compositeRating: {
			usage: 0.7,
			passing: 0.65,
			shootingThreePointer: 0.62,
			pace: 0.6,
			athleticism: 0.55,
			defense: 0.5,
		},
	},
	{
		pid: 2,
		pos: "C",
		compositeRating: {
			usage: 0.55,
			passing: 0.4,
			shootingLowPost: 0.7,
			shootingAtRim: 0.7,
			shootingThreePointer: 0.3,
			pace: 0.45,
			athleticism: 0.55,
			defenseInterior: 0.65,
			defense: 0.62,
			rebounding: 0.7,
		},
	},
	{
		pid: 3,
		pos: "SF",
		compositeRating: {
			usage: 0.5,
			passing: 0.5,
			shootingThreePointer: 0.58,
			pace: 0.55,
			athleticism: 0.65,
			defense: 0.72,
			defensePerimeter: 0.7,
		},
	},
];

test("les tactiques automatiques sont deterministes et bornees", () => {
	const a = autoTacticsForRoster(roster);
	const b = autoTacticsForRoster(roster);
	assertDeep(a, b);

	const normalized = normalizeTeamTactics(a);
	const resolved = resolveTeamTactics(a);
	if (normalized.offense!.tempo! < 0 || normalized.offense!.tempo! > 100) {
		throw new Error("tempo hors bornes");
	}
	if (
		normalized.defense!.coverage!.drop! < 0 ||
		normalized.defense!.coverage!.drop! > 100
	) {
		throw new Error("couverture hors bornes");
	}
	if (resolved.defense.stopperPid !== 3) {
		throw new Error(`stopper attendu 3, recu ${resolved.defense.stopperPid}`);
	}
	if (!resolved.offense.roles[1] && !resolved.offense.roles[2]) {
		throw new Error("aucun role attribue");
	}
	if (resolved.offense.roles[1] !== "creator") {
		throw new Error("le meneur le plus utilise doit etre createur");
	}
	if (resolved.offense.roles[2] !== "post") {
		throw new Error("le pivot doit etre post");
	}
	if (
		resolved.offense.roles[3] !== "spotUp" &&
		resolved.offense.roles[3] !== "stopper"
	) {
		throw new Error("le troisieme joueur doit avoir un role");
	}
});

test("roster vide : retourne les tactiques neutres", () => {
	const auto = autoTacticsForRoster([]);
	assertDeep(auto, normalizeTeamTactics(undefined));
});

function assertDeep(a: unknown, b: unknown) {
	if (JSON.stringify(a) !== JSON.stringify(b)) {
		throw new Error(
			`deep equal failed: ${JSON.stringify(a)} != ${JSON.stringify(b)}`,
		);
	}
}
