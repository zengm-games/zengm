/**
 * Client HTTP du serveur GM local (zengm2d/gm/serve.py).
 *
 * Le worker ZenGM tourne dans le navigateur : il ne peut pas lancer de
 * processus Python. Le serveur localhost (charge une seule fois) est donc
 * l'unique point de contact laya. Ce client :
 *  - sonde le serveur une fois par session worker (resultat memoise) ;
 *  - impose un timeout a chaque requete (AbortController) ;
 *  - ne leve JAMAIS d'exception vers le moteur : en cas d'indisponibilite,
 *    l'appelant replie sur les regles locales (rules.basketball.ts).
 *
 * Par defaut http://127.0.0.1:7420 (constante du serveur). L'URL est
 * surchargeable en test via `setLayaServerUrlForTests`.
 */
import type {
	LayaGmContext,
	LayaGmDecideAnswer,
	LayaGmDecideRequest,
	LayaGmDecideResponse,
	LayaGmPing,
	LayaQuestionDef,
	LayaScoreRequest,
	LayaScoreResponse,
} from "../../../common/layaGm.ts";

const DEFAULT_URL = "http://127.0.0.1:7420";
const PROBE_TIMEOUT_MS = 3000;
const DECIDE_TIMEOUT_MS = 8000; // batch de 30 contextes mesure a ~4 s (voir reports/gm-laya-batch-bench.json)
const SCORE_TIMEOUT_MS = 5000;

let serverUrl = DEFAULT_URL;

// Sonde memoisee pour toute la session du worker : -1 = jamais tentee,
// 0 = indisponible, 1 = disponible. Un serveur lance en cours de session est
// pris en compte a la prochaine passe (re-sonde periodique douce).
let probeState: -1 | 0 | 1 = -1;
let lastProbeTs = 0;
const PROBE_RETRY_MS = 60000;

export const setLayaServerUrlForTests = (url: string | undefined) => {
	serverUrl = url ?? DEFAULT_URL;
	probeState = -1;
	lastProbeTs = 0;
};

export const resetLayaServerStateForTests = () => {
	setLayaServerUrlForTests(undefined);
};

type FetchInit = {
	method: string;
	headers?: Record<string, string>;
	body?: string;
	signal?: AbortSignal;
};

const fetchJson = async <T>(
	path: string,
	init: FetchInit,
	timeoutMs: number,
): Promise<T> => {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		const response = await fetch(`${serverUrl}${path}`, {
			...init,
			signal: controller.signal,
		});
		if (!response.ok) {
			let message = `HTTP ${response.status}`;
			try {
				const body = (await response.json()) as { error?: string };
				if (body.error) {
					message = body.error;
				}
			} catch {}
			throw new Error(message);
		}
		return (await response.json()) as T;
	} finally {
		clearTimeout(timer);
	}
};

/**
 * Sonde de disponibilite : memoisee pour la session, re-essai possible apres
 * PROBE_RETRY_MS (serveur lance en cours de partie). Retourne null si absent.
 */
export const probeLayaServer = async (): Promise<LayaGmPing | null> => {
	if (
		probeState === 1 ||
		(probeState === 0 && Date.now() - lastProbeTs < PROBE_RETRY_MS)
	) {
		return probeState === 1
			? {
					ok: true,
					ready: true,
					backend: "laya",
					modelVersion: null,
					adapterVersion: "",
					loadError: null,
					loadSeconds: null,
				}
			: null;
	}
	lastProbeTs = Date.now();
	try {
		const ping = await fetchJson<LayaGmPing>(
			"/ping",
			{ method: "GET" },
			PROBE_TIMEOUT_MS,
		);
		if (ping.ok && ping.ready && ping.backend === "laya") {
			probeState = 1;
			return ping;
		}
		probeState = 0;
		return null;
	} catch {
		probeState = 0;
		return null;
	}
};

/**
 * Decisions GM en batch. En cas d'echec (serveur absent, timeout, HTTP),
 * retourne null : l'appelant applique le repli regles par equipe.
 */
export const layaDecideBatch = async (
	contexts: LayaGmContext[],
	outcome: string,
): Promise<LayaGmDecideAnswer[] | null> => {
	const ping = await probeLayaServer();
	if (!ping) {
		return null;
	}
	try {
		const body: LayaGmDecideRequest = { contexts, outcome };
		const response = await fetchJson<LayaGmDecideResponse>(
			"/decide",
			{
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(body),
			},
			DECIDE_TIMEOUT_MS,
		);
		return response.answers;
	} catch {
		// Serveur tombe entre la sonde et la requete : repli.
		probeState = 0;
		return null;
	}
};

/** Scoring narratif brut ; null si serveur indisponible. */
export const layaScoreBatch = async (
	states: LayaScoreRequest["states"],
	questions: Record<string, LayaQuestionDef>,
): Promise<LayaScoreResponse["answers"] | null> => {
	const ping = await probeLayaServer();
	if (!ping) {
		return null;
	}
	try {
		const body: LayaScoreRequest = { states, questions };
		const response = await fetchJson<LayaScoreResponse>(
			"/score",
			{
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(body),
			},
			SCORE_TIMEOUT_MS,
		);
		return response.answers;
	} catch {
		probeState = 0;
		return null;
	}
};
