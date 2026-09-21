export declare const COURT_LENGTH = 28.65;
export declare const COURT_WIDTH = 15.24;
/**
 * Centre du terrain.
 */
export declare const COURT_CENTER: {
    x: number;
    y: number;
};
/**
 * Modele de donnees de la vue tactique.
 *
 * Un `TacticBoard` = positions des joueurs + ballon + dessins + animation +
 * couleurs des equipes. Tout est JSON-serialisable (localStorage) et toute
 * mutation passe par `applyMutation` pour alimenter l'annulation.
 */
export type ArrowKind = "passe" | "dribble" | "ecran" | "deplacement";
export type DrawElement = {
    id: string;
    kind: "fleche";
    arrow: ArrowKind;
    points: Array<{
        x: number;
        y: number;
    }>;
    team: 0 | 1 | null;
    label?: string;
} | {
    id: string;
    kind: "libre";
    points: Array<{
        x: number;
        y: number;
    }>;
    team: 0 | 1 | null;
} | {
    id: string;
    kind: "zone";
    x: number;
    y: number;
    w: number;
    h: number;
    team: 0 | 1 | null;
    label?: string;
} | {
    id: string;
    kind: "texte";
    x: number;
    y: number;
    text: string;
    team: 0 | 1 | null;
};
export type StepKeyframe = {
    /** Positions (metres) des joueurs et du ballon a cette etape. */
    positions: Record<string, {
        x: number;
        y: number;
    }>;
    ball: {
        x: number;
        y: number;
        z: number;
    };
    label: string;
};
export type TacticAnimation = {
    steps: StepKeyframe[];
    playing: boolean;
    speed: number;
};
export type TacticTeam = {
    name: string;
    primary: string;
    secondary: string;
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
    positions: Record<string, {
        x: number;
        y: number;
    }>;
    ball: {
        x: number;
        y: number;
        z: number;
    };
    drawings: DrawElement[];
    animation: TacticAnimation;
};
export declare const START_POSITIONS: () => Record<string, {
    x: number;
    y: number;
}>;
export declare const createBoard: (name: string, teams?: [TacticTeam, TacticTeam]) => TacticBoard;
/** Mutations annulables : chaque entree decrit comment revenir en arriere. */
export type Mutation = {
    type: "positions";
    before: Record<string, {
        x: number;
        y: number;
    }>;
    after: Record<string, {
        x: number;
        y: number;
    }>;
} | {
    type: "ball";
    before: {
        x: number;
        y: number;
        z: number;
    };
    after: {
        x: number;
        y: number;
        z: number;
    };
} | {
    type: "drawings";
    before: DrawElement[];
    after: DrawElement[];
} | {
    type: "board";
    before: Partial<TacticBoard>;
    after: Partial<TacticBoard>;
};
/** Validation tolerant : rejette proprement un enregistrement corrompu. */
export declare const validateBoard: (raw: unknown) => {
    ok: true;
    board: TacticBoard;
} | {
    ok: false;
    error: string;
};
/**bornage des positions au terrain (metres, marge pion 0.5). */
export declare const clampToCourt: (x: number, y: number, halfCourt: boolean) => {
    x: number;
    y: number;
};
