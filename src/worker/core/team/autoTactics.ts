/**
 * Tactiques automatiques d'une equipe deduites de son effectif (equipes IA,
 * ou bouton "Auto" de la page Tactics). Fonction pure et deterministe : les
 * compositeRatings sont ceux de `loadTeams` (echelle ~0..1, 0.5 = moyen).
 * Les valeurs restent dans une plage moderee : c'est une identite, pas un
 * min-max. Le moteur borne de toute facon tout ce qui entre.
 */
import {
	defaultTeamTactics,
	normalizeTeamTactics,
	type PlayerRole,
	type TeamTactics,
} from "../../../common/tactics.ts";

export type AutoTacticsPlayer = {
	pid?: number;
	id?: number;
	pos?: string;
	compositeRating?: Record<string, number>;
};

const cr = (p: AutoTacticsPlayer, key: string): number => {
	const value = p.compositeRating?.[key];
	return typeof value === "number" && Number.isFinite(value) ? value : 0.5;
};

const clamp = (value: number, min: number, max: number): number =>
	Math.min(max, Math.max(min, value));

const round = (value: number): number => Math.round(value);

const avg = (
	players: AutoTacticsPlayer[],
	pick: (p: AutoTacticsPlayer) => number,
): number => {
	if (players.length === 0) {
		return 0.5;
	}
	let sum = 0;
	for (const p of players) {
		sum += pick(p);
	}
	return sum / players.length;
};

export const autoTacticsForRoster = (
	input: AutoTacticsPlayer[],
): TeamTactics => {
	const players = input.filter((p) => (p.pid ?? p.id) !== undefined);
	if (players.length === 0) {
		return defaultTeamTactics();
	}
	const pidOf = (p: AutoTacticsPlayer): number => (p.pid ?? p.id) as number;
	const isBig = (p: AutoTacticsPlayer): boolean => {
		const pos = p.pos ?? "";
		return pos === "C" || pos === "PF" || pos === "F-C" || pos === "PF-C";
	};

	const avgPace = avg(players, (p) => cr(p, "pace"));
	const avgAth = avg(players, (p) => cr(p, "athleticism"));
	const avgPass = avg(players, (p) => cr(p, "passing"));
	const avgThree = avg(players, (p) => cr(p, "shootingThreePointer"));
	const avgInside = avg(players, (p) => cr(p, "shootingAtRim"));
	const avgPost = avg(players, (p) => cr(p, "shootingLowPost"));
	const avgDef = avg(players, (p) => cr(p, "defense"));

	const tactics = defaultTeamTactics();
	tactics.offense!.tempo = round(clamp(50 + (avgPace - 0.5) * 70, 25, 75));
	tactics.offense!.pickAndRollRate = round(
		clamp(50 + (avgPass - 0.5) * 90 + (avgAth - 0.5) * 40, 20, 80),
	);
	tactics.offense!.transition = round(
		clamp(50 + (avgPace - 0.5) * 100, 20, 85),
	);
	tactics.offense!.ballMovement = round(
		clamp(50 + (avgPass - 0.5) * 100, 25, 80),
	);
	tactics.offense!.shotProfile = {
		threePointer: Number(clamp(1 + (avgThree - 0.5) * 2, 0.6, 1.6).toFixed(2)),
		atRim: Number(clamp(1 + (avgInside - 0.5) * 1.8, 0.6, 1.5).toFixed(2)),
		lowPost: Number(clamp(1 + (avgPost - 0.5) * 1.6, 0.6, 1.5).toFixed(2)),
		midRange: Number(clamp(1 - (avgThree - 0.5) * 0.8, 0.6, 1.4).toFixed(2)),
	};

	// Defense : switch avec des grands mobiles, ice avec des interieurs IQ.
	const avgBigAth = avg(players.filter(isBig), (p) => cr(p, "athleticism"));
	const avgBigIQ = avg(players.filter(isBig), (p) => cr(p, "defenseInterior"));
	tactics.defense!.coverage = {
		drop: round(clamp(55 - (avgBigAth - 0.5) * 60, 25, 75)),
		switch: round(clamp(50 + (avgBigAth - 0.5) * 110, 20, 80)),
		ice: round(clamp(50 + (avgBigIQ - 0.5) * 90, 20, 75)),
	};
	tactics.defense!.helpDepth = round(clamp(50 + (avgDef - 0.5) * 70, 30, 70));
	tactics.defense!.pressure = round(clamp(50 + (avgAth - 0.5) * 90, 25, 75));

	// Roles : un joueur par role, en evitant les doublons quand possible.
	const used = new Set<number>();
	const pickBest = (
		score: (p: AutoTacticsPlayer) => number,
	): AutoTacticsPlayer | undefined => {
		let best: AutoTacticsPlayer | undefined;
		let bestScore = -Infinity;
		for (const p of players) {
			const pid = pidOf(p);
			if (used.has(pid)) {
				continue;
			}
			const value = score(p);
			if (
				value > bestScore ||
				(value === bestScore && best && pid < pidOf(best))
			) {
				bestScore = value;
				best = p;
			}
		}
		if (best) {
			used.add(pidOf(best));
		}
		return best;
	};
	const roles: Record<string, PlayerRole> = {};
	const setRole = (role: PlayerRole, p?: AutoTacticsPlayer) => {
		if (p) {
			roles[String(pidOf(p))] = role;
		}
	};
	setRole(
		"creator",
		pickBest((p) => cr(p, "usage") + cr(p, "passing") * 0.5),
	);
	setRole(
		"post",
		pickBest(
			(p) =>
				cr(p, "shootingLowPost") +
				(isBig(p) ? 0.25 : 0) +
				cr(p, "rebounding") * 0.3,
		),
	);
	setRole(
		"spotUp",
		pickBest((p) => cr(p, "shootingThreePointer") * 1.2),
	);
	setRole(
		"cutter",
		pickBest(
			(p) =>
				cr(p, "pace") * 0.8 + cr(p, "athleticism") * 0.6 - cr(p, "usage") * 0.3,
		),
	);
	setRole(
		"roller",
		pickBest(
			(p) =>
				cr(p, "athleticism") +
				cr(p, "shootingAtRim") * 0.6 +
				(isBig(p) ? 0.2 : 0),
		),
	);
	// Le stoppeur est une affectation defensive (stopperPid), independante du
	// role offensif unique d'un joueur : on le choisit sur tout l'effectif.
	let stopper: AutoTacticsPlayer | undefined;
	let bestDefense = -Infinity;
	for (const p of players) {
		const value = cr(p, "defense") + cr(p, "defensePerimeter") * 0.3;
		if (
			value > bestDefense ||
			(value === bestDefense && stopper && pidOf(p) < pidOf(stopper))
		) {
			bestDefense = value;
			stopper = p;
		}
	}
	if (stopper) {
		tactics.defense!.stopperPid = pidOf(stopper);
		if (!roles[String(pidOf(stopper))]) {
			roles[String(pidOf(stopper))] = "stopper";
		}
	}
	tactics.offense!.roles = roles;

	// Pas de systeme nomme impose : le moteur garde son plan adaptatif. Le
	// bouton Auto propose une identite de curseurs/roles, pas un playbook.
	tactics.offense!.activeSet = null;
	return normalizeTeamTactics(tactics);
};
