/**
 * Tactiques d'equipe (moteur 1.18.0) : les intentions du joueur/coach que le
 * plan de possession et le placement lisent.
 *
 * Principe de conception (spec tactique) :
 *  - tout est un LOG-FACTEUR centre sur 0 ou un facteur multiplicatif dont la
 *    valeur neutre vaut EXACTEMENT 1 / 0 : des tactiques neutres reproduisent
 *    la baseline au bit pres (meme `simHash`) ;
 *  - les bornes sont celles des autres couches (`possessionMemory.ts`,
 *    `defensiveProfile.ts`) : une tactique deplace des probabilites, elle ne
 *    remplace ni les ratings ni le talent du cinq ;
 *  - aucun appel au hasard ici : la tactique est une entree deterministe du
 *    moteur, les tirages restent dans les canaux RNG existants.
 */
import type { CoverageKind } from "./defensiveProfile.ts";
import type { ZoneKey } from "./possessionMemory.ts";
import type { TacticDrawing } from "./tacticConstraints.ts";

export const PLAYER_ROLES = [
	"creator",
	"roller",
	"post",
	"spotUp",
	"cutter",
	"stopper",
] as const;
export type PlayerRole = (typeof PLAYER_ROLES)[number];

export const PLAY_ACTIONS = [
	"pickAndRoll",
	"postUp",
	"iso",
	"motion",
	"fiveOut",
] as const;
export type PlayAction = (typeof PLAY_ACTIONS)[number];

export const ZONE_KEYS_ALL: ZoneKey[] = [
	"threePointer",
	"atRim",
	"lowPost",
	"midRange",
];

export type PlaySet = {
	name: string;
	action: PlayAction;
	/** Zone cible du systeme (facultative : un systeme peut rester equilibre). */
	zone?: ZoneKey;
	/** Porteur designe (facultatif : sinon choix normal par talent/role). */
	handlerPid?: number;
	/** Poseur d'ecran designe (facultatif : sinon le plus grand). */
	screenerPid?: number;
};

export type TacticsRuleInput = {
	/** Conditions evaluees au debut de chaque possession. */
	when?: {
		periodMin?: number;
		periodMax?: number;
		/** Difference de score du point de vue de l'equipe (score equipe - adversaire). */
		scoreDiffMin?: number;
		scoreDiffMax?: number;
	};
	offense?: {
		/** Nom du systeme a jouer (null = aucun systeme). */
		activeSet?: string | null;
		/** Zone ciblee ajoutee (facultative). */
		zone?: ZoneKey | null;
		/** Nouveau curseur de tempo 0..100 (facultatif). */
		tempo?: number;
	};
	defense?: {
		/** Priorites de couverture a appliquer (facultatives). */
		coverage?: Partial<Record<CoverageKind, number>>;
	};
};

export type TeamTactics = {
	/** Dessins du tableau tactique (J8), rattaches a l'equipe (team ignore). */
	drawings?: TacticDrawing[];
	/**
	 * Plan de match : regles situationnelles evaluees a chaque possession (dans
	 * l'ordre, la derniere regle qui matche l'emporte ; le plan clutch des deux
	 * dernieres minutes reste prioritaire s'il est defini).
	 */
	plans?: TacticsRuleInput[];
	offense?: {
		/** 0..100, 50 neutre. Plus haut = possessions plus courtes. */
		tempo?: number;
		/** Poids relatifs par zone (1 = neutre). Ex. { threePointer: 1.6 }. */
		shotProfile?: Partial<Record<ZoneKey, number>>;
		/** 0..100, 50 neutre. Volume relatif de pick-and-roll. */
		pickAndRollRate?: number;
		/** 0..100, 50 neutre. Lit la faiblesse de transition adverse. */
		transition?: number;
		/** 0..100, 50 neutre. Plus haut = circulation plus exigeante. */
		ballMovement?: number;
		/** Nom du systeme actif (dans playbook ou preset). */
		activeSet?: string | null;
		/** Systeme utilise dans les 2 dernieres minutes (sinon activeSet). */
		clutchSet?: string | null;
		/** Zone privilegiee dans les 2 dernieres minutes (facultative). */
		clutchZone?: ZoneKey | null;
		playbook?: PlaySet[];
		/** Roles par pid (cles = pid en chaine, compatible JSON). */
		roles?: Record<string, PlayerRole>;
	};
	defense?: {
		/** 0..100 par couverture (50 partout = neutre). */
		coverage?: Partial<Record<CoverageKind, number>>;
		/** 0..100, 50 neutre. Profondeur de l'aide cote faible. */
		helpDepth?: number;
		/** 0..100, 50 neutre. Pression sur le porteur (deny/contest). */
		pressure?: number;
		/** Meilleur defenseur : prend le meilleur attaquant adverse sur le terrain. */
		stopperPid?: number;
		/** Appariements explicites defenseur -> homme (pids). */
		matchups?: Array<{ defenderPid: number; manPid: number }>;
		/** Priorites de couverture en fin de match (absent = coverage normal). */
		clutchCoverage?: Partial<Record<CoverageKind, number>> | null;
	};
};

export type ResolvedTacticsRule = {
	when: {
		periodMin: number;
		periodMax: number;
		scoreDiffMin: number;
		scoreDiffMax: number;
	};
	offense: {
		activeSet?: PlaySet | null;
		zone: ZoneKey | null;
		tempo: number | null;
	};
	defense: {
		coverage: Record<CoverageKind, number> | null;
	};
};

export type ResolvedOffenseTactics = {
	tempo: number;
	shotProfile: Record<ZoneKey, number>;
	pickAndRollRate: number;
	transition: number;
	ballMovement: number;
	playbook: PlaySet[];
	activeSet: PlaySet | null;
	clutchSet: PlaySet | null;
	clutchZone: ZoneKey | null;
	roles: Record<number, PlayerRole>;
};

export type ResolvedDefenseTactics = {
	coverage: Record<CoverageKind, number>;
	helpDepth: number;
	pressure: number;
	stopperPid: number | null;
	matchups: Array<{ defenderPid: number; manPid: number }>;
	clutchCoverage: Record<CoverageKind, number> | null;
};

export type ResolvedTeamTactics = {
	drawings: TacticDrawing[];
	plans: ResolvedTacticsRule[];
	offense: ResolvedOffenseTactics;
	defense: ResolvedDefenseTactics;
};

/** Systemes nommes proposes par le moteur (l'UI peut les afficher tels quels). */
export const PLAY_PRESETS: PlaySet[] = [
	{ name: "Pick and Roll", action: "pickAndRoll", zone: "atRim" },
	{ name: "Five Out", action: "fiveOut", zone: "threePointer" },
	{ name: "Post Up", action: "postUp", zone: "lowPost" },
	{ name: "Motion", action: "motion" },
	{ name: "Iso", action: "iso", zone: "midRange" },
];

const clamp = (value: number, min: number, max: number): number =>
	Math.min(max, Math.max(min, value));

const finiteOr = (value: unknown, fallback: number): number => {
	const n = typeof value === "number" ? value : Number(value);
	return Number.isFinite(n) ? n : fallback;
};

const clamp100 = (value: unknown, fallback: number): number =>
	clamp(finiteOr(value, fallback), 0, 100);

const isRole = (value: unknown): value is PlayerRole =>
	typeof value === "string" &&
	(PLAYER_ROLES as readonly string[]).includes(value);

const isAction = (value: unknown): value is PlayAction =>
	typeof value === "string" &&
	(PLAY_ACTIONS as readonly string[]).includes(value);

const isZone = (value: unknown): value is ZoneKey =>
	typeof value === "string" && (ZONE_KEYS_ALL as string[]).includes(value);

const sanitizeSet = (raw: any): PlaySet | null => {
	if (!raw || typeof raw !== "object" || typeof raw.name !== "string") {
		return null;
	}
	const name = raw.name.trim().slice(0, 48);
	if (name.length === 0 || !isAction(raw.action)) {
		return null;
	}
	const set: PlaySet = { name, action: raw.action };
	if (isZone(raw.zone)) {
		set.zone = raw.zone;
	}
	if (Number.isInteger(raw.handlerPid)) {
		set.handlerPid = raw.handlerPid;
	}
	if (Number.isInteger(raw.screenerPid)) {
		set.screenerPid = raw.screenerPid;
	}
	return set;
};

/** Tactiques neutres : le moteur se comporte comme avant toute tactique. */
export const neutralTeamTactics = (): ResolvedTeamTactics => ({
	drawings: [],
	plans: [],
	offense: {
		tempo: 50,
		shotProfile: { threePointer: 1, atRim: 1, lowPost: 1, midRange: 1 },
		pickAndRollRate: 50,
		transition: 50,
		ballMovement: 50,
		playbook: [],
		activeSet: null,
		clutchSet: null,
		clutchZone: null,
		roles: {},
	},
	defense: {
		coverage: { drop: 50, switch: 50, ice: 50 },
		helpDepth: 50,
		pressure: 50,
		stopperPid: null,
		matchups: [],
		clutchCoverage: null,
	},
});

const finitePoint = (value: any): { x: number; y: number } | null => {
	if (!value || typeof value !== "object") {
		return null;
	}
	const x = Number(value.x);
	const y = Number(value.y);
	if (!Number.isFinite(x) || !Number.isFinite(y)) {
		return null;
	}
	return { x, y };
};

/**
 * Nettoie les dessins du tableau tactique : suppression de ce qui n'est pas
 * exploitable par `constraintsFromDrawings`, plafond de nombre d'elements et
 * de points par trace. Le champ `team` est neutralise ici : le moteur le
 * rattache au cote de l'equipe qui porte les dessins.
 */
const sanitizeDrawings = (raw: unknown): TacticDrawing[] => {
	if (!Array.isArray(raw)) {
		return [];
	}
	const out: TacticDrawing[] = [];
	for (const item of raw.slice(0, 200)) {
		if (!item || typeof item !== "object") {
			continue;
		}
		const kind = (item as any).kind;
		if (kind === "fleche") {
			const arrow = (item as any).arrow;
			if (typeof arrow !== "string" || !Array.isArray((item as any).points)) {
				continue;
			}
			const points = (item as any).points
				.slice(0, 100)
				.map(finitePoint)
				.filter((p: any): p is { x: number; y: number } => p !== null);
			if (points.length >= 2) {
				out.push({ kind: "fleche", arrow, team: null, points });
			}
		} else if (kind === "libre") {
			if (!Array.isArray((item as any).points)) {
				continue;
			}
			const points = (item as any).points
				.slice(0, 100)
				.map(finitePoint)
				.filter((p: any): p is { x: number; y: number } => p !== null);
			if (points.length >= 1) {
				out.push({ kind: "libre", team: null, points });
			}
		} else if (kind === "zone") {
			const x = Number((item as any).x);
			const y = Number((item as any).y);
			const w = Number((item as any).w);
			const h = Number((item as any).h);
			if (
				Number.isFinite(x) &&
				Number.isFinite(y) &&
				Number.isFinite(w) &&
				Number.isFinite(h) &&
				w > 0 &&
				h > 0
			) {
				out.push({ kind: "zone", team: null, x, y, w, h });
			}
		} else if (kind === "texte") {
			const text = (item as any).text;
			if (typeof text === "string") {
				out.push({ kind: "texte", team: null, text: text.slice(0, 200) });
			}
		}
	}
	return out;
};

/**
 * Normalise une tactique venue de l'exterieur (sauvegarde, UI, API) : bornage
 * 0..100, pids entiers, roles/actions/zones valides, systeme actif resolu.
 * Ne leve jamais : une tactique corrompue retombe sur le neutre.
 */
export const resolveTeamTactics = (
	raw?: TeamTactics | null,
): ResolvedTeamTactics => {
	const base = neutralTeamTactics();
	if (!raw || typeof raw !== "object") {
		return base;
	}
	base.drawings = sanitizeDrawings((raw as any).drawings);
	const off: any = (raw as any).offense ?? {};
	const def: any = (raw as any).defense ?? {};

	base.offense.tempo = clamp100(off.tempo, 50);
	base.offense.pickAndRollRate = clamp100(off.pickAndRollRate, 50);
	base.offense.transition = clamp100(off.transition, 50);
	base.offense.ballMovement = clamp100(off.ballMovement, 50);

	if (off.shotProfile && typeof off.shotProfile === "object") {
		for (const zone of ZONE_KEYS_ALL) {
			const value = finiteOr(off.shotProfile[zone], 1);
			base.offense.shotProfile[zone] = clamp(value, 0.25, 4);
		}
	}

	if (Array.isArray(off.playbook)) {
		const seen = new Set<string>();
		for (const entry of off.playbook.slice(0, 24)) {
			const set = sanitizeSet(entry);
			if (set && !seen.has(set.name)) {
				seen.add(set.name);
				base.offense.playbook.push(set);
			}
		}
	}

	if (off.roles && typeof off.roles === "object") {
		for (const [key, role] of Object.entries(off.roles)) {
			const pid = Number(key);
			if (Number.isInteger(pid) && pid >= 0 && isRole(role)) {
				base.offense.roles[pid] = role;
			}
		}
	}

	const findSet = (name: unknown): PlaySet | null => {
		if (typeof name !== "string") {
			return null;
		}
		const trimmed = name.trim();
		if (!trimmed) {
			return null;
		}
		const fromBook = base.offense.playbook.find((s) => s.name === trimmed);
		const fromPresets = PLAY_PRESETS.find((s) => s.name === trimmed);
		const found = fromBook ?? fromPresets ?? null;
		return found ? { ...found } : null;
	};
	base.offense.activeSet = findSet(off.activeSet);
	base.offense.clutchSet = findSet(off.clutchSet);
	if (isZone(off.clutchZone)) {
		base.offense.clutchZone = off.clutchZone;
	}

	if (Array.isArray((raw as any).plans)) {
		for (const entry of (raw as any).plans.slice(0, 16)) {
			if (!entry || typeof entry !== "object") {
				continue;
			}
			const when = (entry as any).when ?? {};
			const offRule = (entry as any).offense ?? {};
			const defRule = (entry as any).defense ?? {};
			const rule: ResolvedTacticsRule = {
				when: {
					periodMin: Math.max(1, Math.round(finiteOr(when.periodMin, 1))),
					periodMax: Math.max(1, Math.round(finiteOr(when.periodMax, 99))),
					scoreDiffMin: finiteOr(when.scoreDiffMin, -999),
					scoreDiffMax: finiteOr(when.scoreDiffMax, 999),
				},
				offense: {
					zone: isZone(offRule.zone) ? offRule.zone : null,
					tempo:
						offRule.tempo === undefined || offRule.tempo === null
							? null
							: clamp100(offRule.tempo, 50),
				},
				defense: { coverage: null },
			};
			if (Object.hasOwn(offRule, "activeSet")) {
				rule.offense.activeSet = findSet(offRule.activeSet);
			}
			if (defRule.coverage && typeof defRule.coverage === "object") {
				rule.defense.coverage = {
					drop: clamp100(defRule.coverage.drop, 50),
					switch: clamp100(defRule.coverage.switch, 50),
					ice: clamp100(defRule.coverage.ice, 50),
				};
			}
			base.plans.push(rule);
		}
	}

	if (def.coverage && typeof def.coverage === "object") {
		for (const coverage of ["drop", "switch", "ice"] as CoverageKind[]) {
			base.defense.coverage[coverage] = clamp100(def.coverage[coverage], 50);
		}
	}
	base.defense.helpDepth = clamp100(def.helpDepth, 50);
	base.defense.pressure = clamp100(def.pressure, 50);
	if (def.clutchCoverage && typeof def.clutchCoverage === "object") {
		base.defense.clutchCoverage = {
			drop: clamp100(def.clutchCoverage.drop, 50),
			switch: clamp100(def.clutchCoverage.switch, 50),
			ice: clamp100(def.clutchCoverage.ice, 50),
		};
	}
	if (Number.isInteger(def.stopperPid) && def.stopperPid >= 0) {
		base.defense.stopperPid = def.stopperPid;
	}
	if (Array.isArray(def.matchups)) {
		const seenDefenders = new Set<number>();
		for (const entry of def.matchups.slice(0, 20)) {
			const defenderPid = entry?.defenderPid;
			const manPid = entry?.manPid;
			if (
				Number.isInteger(defenderPid) &&
				defenderPid >= 0 &&
				Number.isInteger(manPid) &&
				manPid >= 0 &&
				!seenDefenders.has(defenderPid)
			) {
				seenDefenders.add(defenderPid);
				base.defense.matchups.push({ defenderPid, manPid });
			}
		}
	}
	return base;
};

/* ------------------------------------------------------------- facteurs */

/**
 * Rythme : facteur multiplicatif sur la moyenne de `plannedShotAt`.
 * 50 -> 1 exactement (baseline), 100 -> 0.85 (tir plus tot, plus rapide),
 * 0 -> 1.15 (possession plus longue).
 */
export const tempoFactor = (tempo: number): number =>
	1 - ((clamp(tempo, 0, 100) - 50) / 50) * 0.15;

/** Volume de PnR : facteur multiplicatif sur `TUNING.ballScreenRate`. */
export const pickAndRollFactor = (rate: number): number =>
	clamp(1 + ((clamp(rate, 0, 100) - 50) / 50) * 0.6, 0.4, 1.8);

/** Gain/plafond du profil de tir (meme discipline que `fitGain`/`totalClip`). */
const SHOT_PROFILE_GAIN = 0.5;
const SHOT_PROFILE_CLIP = 0.5;

/**
 * Log-facteurs de zone issus du profil de tir (poids relatifs, 1 = neutre).
 * Centre sur la moyenne geometrique des 4 zones : un profil uniforme donne 0.
 */
export const shotProfileLogFactors = (
	profile: Record<ZoneKey, number>,
): Record<ZoneKey, number> => {
	const logs = ZONE_KEYS_ALL.map((zone) =>
		Math.log(clamp(profile[zone], 0.25, 4)),
	);
	const min = Math.min(...logs);
	const max = Math.max(...logs);
	const out = {} as Record<ZoneKey, number>;
	if (max - min < 1e-9) {
		// Profil uniforme (ou neutre) : zero EXACT, la baseline reste au bit pres.
		for (const zone of ZONE_KEYS_ALL) {
			out[zone] = 0;
		}
		return out;
	}
	const mean = logs.reduce((sum, value) => sum + value, 0) / logs.length;
	for (let i = 0; i < ZONE_KEYS_ALL.length; i++) {
		const factor = SHOT_PROFILE_GAIN * (logs[i] - mean);
		out[ZONE_KEYS_ALL[i]] = clamp(
			factor,
			-SHOT_PROFILE_CLIP,
			SHOT_PROFILE_CLIP,
		);
	}
	return out;
};

/**
 * Gain/plafond de la priorite de couverture defensive. Plus fort que les autres
 * leviers (1.0 / ±1.2) parce que c'est un reglage explicite du joueur : un
 * curseur switch a 100 doit vraiment produire du switch malgre le prior de
 * ligue (drop 0.68). Neutre = 0 exactement, donc calibration intacte.
 */
const COVERAGE_TACTICS_GAIN = 1.0;
const COVERAGE_TACTICS_CLIP = 1.2;

/**
 * Log-tilts de couverture (drop/switch/ice) issus des curseurs 0..100.
 * 50 partout -> 0 exactement (baseline).
 */
export const coverageTacticsTilt = (
	coverage: Record<CoverageKind, number>,
): Record<CoverageKind, number> => {
	const kinds: CoverageKind[] = ["drop", "switch", "ice"];
	const logs = kinds.map((kind) => Math.log(Math.max(1, coverage[kind])));
	const min = Math.min(...logs);
	const max = Math.max(...logs);
	const out = { drop: 0, switch: 0, ice: 0 } as Record<CoverageKind, number>;
	if (max - min < 1e-9) {
		// Priorite uniforme (ou neutre) : zero EXACT.
		return out;
	}
	const mean = logs.reduce((sum, value) => sum + value, 0) / logs.length;
	for (let i = 0; i < kinds.length; i++) {
		out[kinds[i]] = clamp(
			COVERAGE_TACTICS_GAIN * (logs[i] - mean),
			-COVERAGE_TACTICS_CLIP,
			COVERAGE_TACTICS_CLIP,
		);
	}
	return out;
};

/** Profondeur d'aide : facteur sur HELP_DEPTH_M / MAX_HELP_SAG_M (50 -> 1). */
export const helpDepthFactor = (helpDepth: number): number =>
	1 + ((clamp(helpDepth, 0, 100) - 50) / 50) * 0.4;

/** Pression sur le porteur : facteur sur deny/contest (50 -> 1). */
export const pressureFactor = (pressure: number): number =>
	1 + ((clamp(pressure, 0, 100) - 50) / 50) * 0.25;

/** Marge de passe de l'heuristique : 50 -> 0.2 exactement. */
export const passMarginFactor = (ballMovement: number): number =>
	1 + ((clamp(ballMovement, 0, 100) - 50) / 50) * 0.5;

/** Biais de zone apporte par un role sur le terrain. */
export const roleZoneBias = (
	role: PlayerRole,
): Partial<Record<ZoneKey, number>> => {
	switch (role) {
		case "post":
			return { lowPost: 0.22 };
		case "spotUp":
			return { threePointer: 0.12 };
		case "cutter":
			return { atRim: 0.12 };
		case "roller":
			return { atRim: 0.08 };
		default:
			return {};
	}
};

/** Gain de zone quand un systeme nomme vise une zone. */
export const SET_ZONE_GAIN = 0.55;

/** Gain de zone du plan de fin de match (`clutchZone`). */
export const CLUTCH_ZONE_GAIN = 0.45;

/** Gain de zone d'une regle de plan de match (`plans[].offense.zone`). */
export const PLAN_ZONE_GAIN = 0.45;

/** Score de menace d'un attaquant (pour l'appariement du stopper). */
export const threatScore = (attrs: {
	offenseIQ: number;
	threeShooting: number;
	insideShooting: number;
	midShooting: number;
}): number =>
	attrs.offenseIQ * 0.35 +
	attrs.threeShooting * 0.25 +
	attrs.insideShooting * 0.25 +
	attrs.midShooting * 0.15;
