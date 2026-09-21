/**
 * Erreurs typees du moteur zengm2d.
 * Chaque erreur porte un `code` stable, exploitable par l'adaptateur ZenGM
 * pour afficher un message clair sans jamais ecrire dans la sauvegarde.
 */
export class Zengm2dError extends Error {
	code: string;

	constructor(code: string, message: string) {
		super(message);
		this.name = "Zengm2dError";
		this.code = code;
	}
}

export class InsufficientRosterError extends Zengm2dError {
	constructor(message: string) {
		super("INSUFFICIENT_ROSTER", message);
		this.name = "InsufficientRosterError";
	}
}

export class CorruptedLeagueStateError extends Zengm2dError {
	constructor(message: string) {
		super("CORRUPTED_LEAGUE_STATE", message);
		this.name = "CorruptedLeagueStateError";
	}
}

export class UnreplayableMatchError extends Zengm2dError {
	constructor(message: string) {
		super("UNREPLAYABLE_MATCH", message);
		this.name = "UnreplayableMatchError";
	}
}

export class ModelUnavailableError extends Zengm2dError {
	constructor(message: string) {
		super("MODEL_UNAVAILABLE", message);
		this.name = "ModelUnavailableError";
	}
}
