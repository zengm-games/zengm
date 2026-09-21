export const COURT_LENGTH = 28.65;
export const COURT_WIDTH = 15.24;

/**
 * Centre du terrain.
 */
export const COURT_CENTER = { x: COURT_LENGTH / 2, y: COURT_WIDTH / 2 };

/**
 * Modele de donnees de la vue tactique.
 *
 * Un `TacticBoard` = positions des joueurs + ballon + dessins + animation +
 * couleurs des equipes. Tout est JSON-serialisable (localStorage) et toute
 * mutation passe par `applyMutation` pour alimenter l'annulation.
 */

export type ArrowKind = "passe" | "dribble" | "ecran" | "deplacement";

export type DrawElement =
	| { id: string; kind: "fleche"; arrow: ArrowKind; points: Array<{ x: number; y: number }>; team: 0 | 1 | null; label?: string }
	| { id: string; kind: "libre"; points: Array<{ x: number; y: number }>; team: 0 | 1 | null }
	| { id: string; kind: "zone"; x: number; y: number; w: number; h: number; team: 0 | 1 | null; label?: string }
	| { id: string; kind: "texte"; x: number; y: number; text: string; team: 0 | 1 | null };

export type StepKeyframe = {
	/** Positions (metres) des joueurs et du ballon a cette etape. */
	positions: Record<string, { x: number; y: number }>;
	ball: { x: number; y: number; z: number };
	label: string;
};

export type TacticAnimation = {
	steps: StepKeyframe[];
	playing: boolean;
	speed: number;
};

export type TacticTeam = {
	name: string;
	primary: string; // hex
	secondary: string; // hex
};

export type TacticBoard = {
	schema: "zengm2d.tactic.v1";
	id: string;
	name: string;
	createdAt: string;
	updatedAt: string;
	halfCourt: boolean;
	teams: [TacticTeam, TacticTeam];
	/** Equipe qui teinte le parquet : 0 = domicile, 1 = exterieur. */
	parquetTeam: 0 | 1;
	positions: Record<string, { x: number; y: number }>;
	ball: { x: number; y: number; z: number };
	drawings: DrawElement[];
	animation: TacticAnimation;
};

export const START_POSITIONS = (): Record<string, { x: number; y: number }> => {
	// Repere metres : x 0..28.65, y 0..15.24 ; equipe 0 a gauche.
	const positions: Record<string, { x: number; y: number }> = {};
	const home = [
		[4.5, 7.6],
		[7.5, 3.4],
		[7.5, 11.8],
		[10.5, 5.6],
		[10.5, 9.6],
	];
	const away = [
		[24.1, 7.6],
		[21.1, 3.4],
		[21.1, 11.8],
		[18.1, 5.6],
		[18.1, 9.6],
	];
	home.forEach(([x, y], i) => (positions[`h${i}`] = { x, y }));
	away.forEach(([x, y], i) => (positions[`a${i}`] = { x, y }));
	return positions;
};

export const createBoard = (name: string, teams?: [TacticTeam, TacticTeam]): TacticBoard => {
	const now = new Date().toISOString();
	return {
		schema: "zengm2d.tactic.v1",
		id: `t_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`,
		name,
		createdAt: now,
		updatedAt: now,
		halfCourt: false,
		teams: teams ?? [
			{ name: "Equipe Verte", primary: "#11725e", secondary: "#f5f1e8" },
			{ name: "Equipe Bleue", primary: "#028aee", secondary: "#f5f1e8" },
		],
		parquetTeam: 0,
		positions: START_POSITIONS(),
		ball: { x: COURT_CENTER.x, y: COURT_CENTER.y, z: 0 },
		drawings: [],
		animation: { steps: [], playing: false, speed: 1 },
	};
};

/** Mutations annulables : chaque entree decrit comment revenir en arriere. */
export type Mutation =
	| { type: "positions"; before: Record<string, { x: number; y: number }>; after: Record<string, { x: number; y: number }> }
	| { type: "ball"; before: { x: number; y: number; z: number }; after: { x: number; y: number; z: number } }
	| { type: "drawings"; before: DrawElement[]; after: DrawElement[] }
	| { type: "board"; before: Partial<TacticBoard>; after: Partial<TacticBoard> };

/** Validation tolerant : rejette proprement un enregistrement corrompu. */
export const validateBoard = (raw: unknown): { ok: true; board: TacticBoard } | { ok: false; error: string } => {
	try {
		const board = raw as TacticBoard;
		if (!board || typeof board !== "object") {
			return { ok: false, error: "Enregistrement illisible (contenu vide)." };
		}
		if (board.schema !== "zengm2d.tactic.v1") {
			return { ok: false, error: `Schéma inconnu : ${String((board as { schema?: string }).schema ?? "absent")}. Enregistrement rejeté.` };
		}
		if (!board.id || !board.name) {
			return { ok: false, error: "Enregistrement incomplet (identifiant ou nom manquant)." };
		}
		if (!Array.isArray(board.drawings) || !Array.isArray(board.animation?.steps ?? [])) {
			return { ok: false, error: "Données de dessin ou d'animation corrompues." };
		}
		if (!board.positions || typeof board.positions !== "object") {
			return { ok: false, error: "Positions des joueurs absentes ou corrompues." };
		}
		for (const [key, value] of Object.entries(board.positions)) {
			if (typeof value?.x !== "number" || typeof value?.y !== "number" || !Number.isFinite(value.x) || !Number.isFinite(value.y)) {
				return { ok: false, error: `Position invalide pour le pion ${key}.` };
			}
		}
		for (const team of board.teams ?? []) {
			if (typeof team?.primary !== "string" || !/^#[0-9a-fA-F]{3,6}$/.test(team.primary)) {
				return { ok: false, error: `Couleur d'équipe invalide (${String(team?.primary)}) : repli sur les couleurs par défaut.` };
			}
		}
		return { ok: true, board };
	} catch (error) {
		return { ok: false, error: `Enregistrement corrompu : ${(error as Error).message}` };
	}
};

/**bornage des positions au terrain (metres, marge pion 0.5). */
export const clampToCourt = (x: number, y: number, halfCourt: boolean): { x: number; y: number } => {
	const maxX = halfCourt ? COURT_LENGTH / 2 - 0.5 : COURT_LENGTH - 0.5;
	return {
		x: Math.min(Math.max(x, 0.5), maxX),
		y: Math.min(Math.max(y, 0.5), COURT_WIDTH - 0.5),
	};
};


