/**
 * Erreurs typees du moteur zengm2d.
 * Chaque erreur porte un `code` stable, exploitable par l'adaptateur ZenGM
 * pour afficher un message clair sans jamais ecrire dans la sauvegarde.
 */
export declare class Zengm2dError extends Error {
    code: string;
    constructor(code: string, message: string);
}
export declare class InsufficientRosterError extends Zengm2dError {
    constructor(message: string);
}
export declare class CorruptedLeagueStateError extends Zengm2dError {
    constructor(message: string);
}
export declare class UnreplayableMatchError extends Zengm2dError {
    constructor(message: string);
}
export declare class ModelUnavailableError extends Zengm2dError {
    constructor(message: string);
}
