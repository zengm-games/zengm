/**
 * Point d'entree de la demonstration navigateur (spec section 10).
 * Branche : ligue synthetique -> adaptateur -> moteur -> lecture -> rendu.
 */
import { leagueToMatchInputs } from "../../engine/src/adapter.js";
import { NBA_CONFIG } from "../../engine/src/sportConfig.js";
import {
	ENGINE_VERSION,
	MatchSimulation,
} from "../../engine/src/simulation.js";
import { syntheticLeague } from "../../engine/src/synthetic.js";
                                                             
import { NeuralNet } from "../../engine/src/neuralNet.js";
import { NeuralPolicy } from "../../engine/src/policy/neural.js";
import { HeuristicPolicy } from "../../engine/src/policy/heuristic.js";
import {
	LivePlayback,
	RecordedPlayback,
	               
	                    
} from "./playback.js";
import { MatchRenderer } from "./renderer.js";

                
	               
	                               
	                              
	                            
	                           
	                                                            
	                                                
	                  
	                 
	                                  
	                                 
	                                         
	                   
	                        
	                                                                             
	                                                 
  

const canvas = document.getElementById("court")                                ;
const statusEl = document.getElementById("status");
const boxscoreEl = document.getElementById("boxscore");
const scrub = document.getElementById("scrub")                           ;

const config = NBA_CONFIG;
let renderer                       = null;
let sim                         = null;
let source                        = null;
let result                     = null;

const api          = {
	ready: false,
	renderer: null,
	source: null,
	sim: null,
	result: null,
	startLiveMatch,
	simulateHeadless,
	pause: () => renderer?.pause(),
	play: () => renderer?.play(),
	setSpeed: (speed        ) => {
		renderer?.setSpeed(speed);
		api.status(`Vitesse x${speed}`);
	},
	seekTick: (tick        ) => renderer?.seekTick(tick),
	seekFraction: (fraction        ) => {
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

function status(message        , kind = "info") {
	if (!statusEl) {
		return;
	}
	statusEl.textContent = message;
	statusEl.className = `status ${kind}`;
}

function buildMeta(
	homeAbbrev        ,
	awayAbbrev        ,
	seed        ,
	policyId        ,
)            {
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
	seed        ,
	policy                                ,
	leagueSeed = 7,
	overall = 62,
)                  {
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

function simulateHeadless(seed        )              {
	const simulation = makeSimulation(seed, new HeuristicPolicy());
	return simulation.run();
}

function startLiveMatch(options                          = {}) {
	const seed = (options.seed          ) ?? `zengm2d:demo:${Date.now()}`;
	const speed = (options.speed          ) ?? 4;
	const policy =
		(options.policy                                  ) ?? new HeuristicPolicy();
	renderer?.destroy();
	sim = makeSimulation(
		seed,
		policy,
		(options.leagueSeed          ) ?? 7,
		(options.overall          ) ?? 62,
	);
	source = new LivePlayback(sim, buildMeta("HOM", "AWY", seed, policy.id));
	renderer = new MatchRenderer({
		canvas: canvas                                     
			                    
		              ,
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
	url        ,
)                                            {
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
		const message = `Modele indisponible (${(error         ).message}) : repli sur heuristic-v1`;
		startLiveMatch({ seed: "zengm2d:neural:fallback", speed: 4 });
		status(message, "warn");
		return { ok: false, message };
	}
}

function renderBoxScore(result             ) {
	if (!boxscoreEl) {
		return;
	}
	const rows           = [];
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
			api.setSpeed(Number((button               ).dataset.speed)),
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
			canvas: canvas                                     
				                    
			              ,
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

function simulateWithTrajectory(seed        )              {
	const simulation = makeSimulation(seed, new HeuristicPolicy());
	(
		simulation                                                  
	).trajectoryMode = 6;
	return simulation.run();
}

                
	                  
		                 
	 
 

wireControls();
startLiveMatch({ seed: "zengm2d:demo:1", speed: 4 });
api.ready = true;
window.zengm2d = api;
status("Moteur zengm2d pret — match de demonstration en cours");
