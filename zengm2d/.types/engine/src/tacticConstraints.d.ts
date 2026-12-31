/**
 * Contraintes tactiques (spec J8) : les dessins de la vue tactique deviennent
 * des instructions que la simulation respecte.
 *
 * Traduction dessin -> moteur :
 *   fleche-passe       -> preference de passe : le porteur cherche ce receveur
 *   fleche-course      -> course hors-ballon : le pion suit le tracé
 *   fleche-dribble     -> trajectoire de dribble du porteur
 *   fleche-ecran       -> ecran : le poseur s'immmobilise sur le segment
 *   zone               -> zone d'attaque privilegiee (bonus de qualite de tir)
 *   texte              -> consigne libre (informatif, journalise)
 */
/**
 * Element de dessin attendu en entree. Le moteur ne depend PAS de la couche de
 * rendu (aucun import de render/) : ce type minimal est structurellement
 * compatible avec `DrawElement` de la vue tactique (`render/pixi/src/tacticModel.ts`),
 * qui reste la source de verite pour l'edition des schemas.
 */
export type TacticDrawing = {
    kind: "fleche";
    arrow: string;
    team: 0 | 1 | null;
    points: Array<{
        x: number;
        y: number;
    }>;
} | {
    kind: "libre";
    team: 0 | 1 | null;
    points: Array<{
        x: number;
        y: number;
    }>;
} | {
    kind: "zone";
    team: 0 | 1 | null;
    x: number;
    y: number;
    w: number;
    h: number;
} | {
    kind: "texte";
    team: 0 | 1 | null;
    text: string;
};
/**
 * Bonus (en metres) applique a la portee de tir credible quand le porteur se
 * trouve dans une zone d'attaque dessinee (J8). Expose ici pour que la
 * simulation (calcul de `inAttackZoneBonus`) et les politiques (choix du type de
 * tir) partagent exactement la meme valeur.
 */
export declare const ZONE_ATTACK_BONUS_M = 0.8;
export type TacticConstraints = {
    /** Courses de deplacement : pid (ou index de spot) -> suite de points metres. */
    runs: Array<{
        pid: string | null;
        team: 0 | 1 | null;
        points: Array<{
            x: number;
            y: number;
        }>;
    }>;
    /** Dribbles preferentiels du porteur. */
    dribbles: Array<{
        team: 0 | 1 | null;
        points: Array<{
            x: number;
            y: number;
        }>;
    }>;
    /** Ecrans : segment + position d'immobilisation. */
    screens: Array<{
        team: 0 | 1 | null;
        from: {
            x: number;
            y: number;
        };
        to: {
            x: number;
            y: number;
        };
    }>;
    /** Zones d'attaque (bonus de qualite si le tir part de la zone). */
    zones: Array<{
        team: 0 | 1 | null;
        x: number;
        y: number;
        w: number;
        h: number;
    }>;
    /** Passes privilegiees (depart -> arrivee, en metres). */
    passes: Array<{
        team: 0 | 1 | null;
        from: {
            x: number;
            y: number;
        };
        to: {
            x: number;
            y: number;
        };
    }>;
    /** Consignes textuelles (journalisees). */
    instructions: string[];
    stats: {
        runs: number;
        dribbles: number;
        screens: number;
        zones: number;
        passes: number;
        instructions: number;
    };
};
/**
 * Convertit les elements de dessin en contraintes moteur.
 * Les coordonnees de la vue tactique sont deja en metres, meme repere que la
 * simulation (x 0..28.65, y 0..15.24) : aucune transformation necessaire.
 */
export declare const constraintsFromDrawings: (drawings: TacticDrawing[]) => TacticConstraints;
/** L'element le plus proche d'un point (metres), pour attribuer une course. */
export declare const nearestRun: (constraints: TacticConstraints, team: 0 | 1, point: {
    x: number;
    y: number;
}) => TacticConstraints["runs"][number] | null;
/** Le point est-il dans une zone d'attaque de l'equipe ? */
export declare const inAttackZone: (constraints: TacticConstraints, team: 0 | 1 | null, point: {
    x: number;
    y: number;
}) => boolean;
/**
 * Fusionne plusieurs jeux de contraintes (J8 global + dessins d'equipe) en un
 * seul objet structurellement identique. `null` si aucun n'est fourni ; un
 * seul jeu est renvoye tel quel (identite de comportement si neutre).
 */
export declare const mergeTacticConstraints: (...parts: Array<TacticConstraints | null | undefined>) => TacticConstraints | null;
