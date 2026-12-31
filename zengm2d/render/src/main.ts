/**
 * Point d'entree de la demonstration navigateur (spec section 10).
 * Branche : ligue synthetique -> adaptateur -> moteur -> lecture -> rendu.
 */
import { leagueToMatchInputs } from "../../engine/src/adapter.ts";
import { NBA_CONFIG } from "../../engine/src/sportConfig.ts";
import {
	ENGINE_VERSION,
	MatchSimulation,
} from "../../engine/src/simulation.ts";
import { syntheticLeague } from "../../engine/src/synthetic.ts";
import type { MatchResult } from "../../engine/src/types.ts";
import { NeuralNet } from "../../engine/src/neuralNet.ts";
import { NeuralPolicy } from "../../engine/src/policy/neural.ts";
import { HeuristicPolicy } from "../../engine/src/policy/heuristic.ts";
import {
	LivePlayback,
	RecordedPlayback,
	type MatchMeta,
	type PlaybackSource,
} from "./playback.ts";
import { MatchRenderer } from "./renderer.ts";

type DemoApi = {
	ready: boolean;
	renderer: MatchRenderer | null;
	source: PlaybackSource | null;
	sim: MatchSimulation | null;
	result: MatchResult | null;
	startLiveMatch: (options?: Record<string, unknown>) => void;
	simulateHeadless: (seed: string) => MatchResult;
	pause: () => void;
	play: () => void;
	setSpeed: (speed: number) => void;
	seekTick: (tick: number) => void;
	seekFraction: (fraction: number) => void;
	resize: () => void;
	snapshot: () => unknown;
	loadNeuralPolicy: (url: string) => Promise<{ ok: boolean; message: string }>;
	status: (message: string, kind?: string) => void;
};

const canvas = document.getElementById("court") as unknown as HTMLCanvasElement;
const statusEl = document.getElementById("status");
const boxscoreEl = document.getElementById("boxscore");
const scrub = document.getElementById("scrub") as HTMLInputElement | null;

const config = NBA_CONFIG;
let renderer: MatchRenderer | null = null;
let sim: MatchSimulation | null = null;
let source: PlaybackSource | null = null;
let result: MatchResult | null = null;

const api: DemoApi = {
	ready: false,
	renderer: null,
	source: null,
	sim: null,
	result: null,
	startLiveMatch,
	simulateHeadless,
	pause: () => renderer?.pause(),
	play: () => renderer?.play(),
	setSpeed: (speed: number) => {
		renderer?.setSpeed(speed);
		api.status(`Vitesse x${speed}`);
	},
	seekTick: (tick: number) => renderer?.seekTick(tick),
	seekFraction: (fraction: number) => {
		if (!renderer || !source) {
			return;
		}
		renderer.seekTick(
			Math.round(source.seekMaxTick * Math.max(0, Math.min(1, fraction))),
		);
	},
	resize: () => renderer?.resize(),
	snapshot: () => renderer?.snapshot() ?? null,
	loadNeuralPolicy,
	status,
};

function status(message: string, kind = "info") {
	if (!statusEl) {
		return;
	}
	statusEl.textContent = message;
	statusEl.className = `status ${kind}`;
}

function buildMeta(
	homeAbbrev: string,
	awayAbbrev: string,
	seed: string,
	policyId: string,
): MatchMeta {
	return {
		seed,
		engineVersion: ENGINE_VERSION,
		modelVersion: policyId === "neural-policy-v1" ? "policy-v1" : "none",
		policyId,
		home: { tid: 0, abbrev: homeAbbrev, name: homeAbbrev },
		away: { tid: 1, abbrev: awayAbbrev, name: awayAbbrev },
	};
}

function makeSimulation(
	seed: string,
	policy: HeuristicPolicy | NeuralPolicy,
	leagueSeed = 7,
	overall = 62,
): MatchSimulation {
	// Une "sauvegarde de ligue" minimale passe par l'adaptateur : c'est le meme
	// chemin que pour une vraie ligue ZenGM.
	const league = syntheticLeague(leagueSeed, overall);
	const { home, away } = leagueToMatchInputs(league, 0, 1);
	return new MatchSimulation({
		seed,
		home,
		away,
		config,
		policy,
		recordTrajectory: "none",
		modelVersion: policy.kind === "neural" ? "policy-v1" : "none",
	});
}

function simulateHeadless(seed: string): MatchResult {
	const simulation = makeSimulation(seed, new HeuristicPolicy());
	return simulation.run();
}

function startLiveMatch(options: Record<string, unknown> = {}) {
	const seed = (options.seed as string) ?? `zengm2d:demo:${Date.now()}`;
	const speed = (options.speed as number) ?? 4;
	const policy =
		(options.policy as HeuristicPolicy | NeuralPolicy) ?? new HeuristicPolicy();
	renderer?.destroy();
	sim = makeSimulation(
		seed,
		policy,
		(options.leagueSeed as number) ?? 7,
		(options.overall as number) ?? 62,
	);
	source = new LivePlayback(sim, buildMeta("HOM", "AWY", seed, policy.id));
	renderer = new MatchRenderer({
		canvas: canvas as unknown as ConstructorParameters<
			typeof MatchRenderer
		>[0]["canvas"],
		source,
		cfg: config,
		speed,
		showHud: true,
		showTrails: true,
	});
	api.renderer = renderer;
	api.source = source;
	api.sim = sim;
	renderer.start();
	status(
		`Match en direct — seed ${seed} — politique ${policy.id} — vitesse x${speed}`,
	);
	void options;
}

async function loadNeuralPolicy(
	url: string,
): Promise<{ ok: boolean; message: string }> {
	try {
		const response = await fetch(url);
		if (!response.ok) {
			throw new Error(`HTTP ${response.status}`);
		}
		const json = await response.json();
		const net = NeuralNet.fromJson(json);
		const policy = new NeuralPolicy({ net, version: json.version ?? "1.0.0" });
		startLiveMatch({
			seed: `zengm2d:neural:${json.version ?? "1"}`,
			policy,
			speed: 4,
		});
		return {
			ok: true,
			message: `Modele ${json.name} v${json.version} charge (${json.layers.length} couches)`,
		};
	} catch (error) {
		const message = `Modele indisponible (${(error as Error).message}) : repli sur heuristic-v1`;
		startLiveMatch({ seed: "zengm2d:neural:fallback", speed: 4 });
		status(message, "warn");
		return { ok: false, message };
	}
}

function renderBoxScore(result: MatchResult) {
	if (!boxscoreEl) {
		return;
	}
	const rows: string[] = [];
	const header = [
		"Joueur",
		"MIN",
		"PTS",
		"REB",
		"AST",
		"STL",
		"BLK",
		"TO",
		"PF",
		"FG",
		"3P",
		"LF",
	];
	rows.push(
		`<h3>Box score — ${result.simHash.slice(0, 18)}… — ${result.policyId}</h3>`,
	);
	for (const team of result.boxScore.teams) {
		rows.push(
			`<h4>${team.abbrev} — ${team.pts} pts — possession ${team.poss.toFixed(1)}</h4>`,
		);
		rows.push("<table><thead><tr>");
		rows.push(header.map((h) => `<th>${h}</th>`).join(""));
		rows.push("</tr></thead><tbody>");
		for (const player of team.players) {
			const reb = player.orb + player.drb;
			rows.push(
				`<tr><td>${player.name}</td><td>${player.min}</td><td>${player.pts}</td><td>${reb}</td><td>${player.ast}</td>` +
					`<td>${player.stl}</td><td>${player.blk}</td><td>${player.tov}</td><td>${player.pf}</td>` +
					`<td>${player.fg}/${player.fga}</td><td>${player.tp}/${player.tpa}</td><td>${player.ft}/${player.fta}</td></tr>`,
			);
		}
		rows.push("</tbody></table>");
	}
	boxscoreEl.innerHTML = rows.join("");
}

function wireControls() {
	document
		.getElementById("btn-play")
		?.addEventListener("click", () => api.play());
	document
		.getElementById("btn-pause")
		?.addEventListener("click", () => api.pause());
	document
		.getElementById("btn-slower")
		?.addEventListener("click", () =>
			api.setSpeed(Math.max(0.25, (renderer?.speed ?? 1) / 2)),
		);
	document
		.getElementById("btn-faster")
		?.addEventListener("click", () =>
			api.setSpeed(Math.min(16, (renderer?.speed ?? 1) * 2)),
		);
	for (const button of Array.from(document.querySelectorAll("[data-speed]"))) {
		button.addEventListener("click", () =>
			api.setSpeed(Number((button as HTMLElement).dataset.speed)),
		);
	}
	document.getElementById("btn-headless")?.addEventListener("click", () => {
		const started = performance.now();
		const output = simulateHeadless("zengm2d:demo:headless");
		const elapsed = performance.now() - started;
		result = output;
		api.result = output;
		renderBoxScore(output);
		status(
			`Simulation sans rendu : ${output.score[0]}-${output.score[1]} en ${elapsed.toFixed(0)} ms (${output.performance.ticks} ticks)`,
		);
	});
	document.getElementById("btn-replay")?.addEventListener("click", () => {
		if (!result) {
			status(
				"Lancez d'abord une simulation pour disposer d'un enregistrement",
				"warn",
			);
			return;
		}
		const recorded = simulateWithTrajectory(result.seed);
		const playback = new RecordedPlayback(
			recorded.trajectory ?? [],
			recorded.events,
			buildMeta("HOM", "AWY", recorded.seed, recorded.policyId),
		);
		renderer?.destroy();
		source = playback;
		renderer = new MatchRenderer({
			canvas: canvas as unknown as ConstructorParameters<
				typeof MatchRenderer
			>[0]["canvas"],
			source,
			cfg: config,
			speed: 2,
			showHud: true,
			showTrails: true,
		});
		api.renderer = renderer;
		api.source = source;
		renderer.start();
		status(
			`Relecture du match enregistre (${recorded.trajectory?.length ?? 0} frames decimees)`,
		);
	});
	scrub?.addEventListener("input", () =>
		api.seekFraction(Number(scrub.value) / 1000),
	);
	window.addEventListener("resize", () => {
		api.resize();
		status(
			`Redimensionnement : ${canvas.clientWidth}x${canvas.clientHeight} — tick courant conserve`,
		);
	});
}

function simulateWithTrajectory(seed: string): MatchResult {
	const simulation = makeSimulation(seed, new HeuristicPolicy());
	(
		simulation as unknown as { trajectoryMode: string | number }
	).trajectoryMode = 6;
	return simulation.run();
}

declare global {
	interface Window {
		zengm2d: DemoApi;
	}
}

wireControls();
startLiveMatch({ seed: "zengm2d:demo:1", speed: 4 });
api.ready = true;
window.zengm2d = api;
status("Moteur zengm2d pret — match de demonstration en cours");
