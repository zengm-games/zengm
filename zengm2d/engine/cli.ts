/**
 * CLI du moteur (spec sections 12.3 et 15).
 *
 *   node cli.ts simulate --games 20 --seed-base 1000 [--policy heuristic|neural] [--json]
 *   node cli.ts generate-dataset --games 50 --seed-base 1000 --out data.jsonl
 *   node cli.ts report --games 50 --seed-base 1000
 *   node cli.ts replay --seed S --match-index 3
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MatchSimulation, simulateMatch, ENGINE_VERSION } from "./src/simulation.ts";
import { HeuristicPolicy } from "./src/policy/heuristic.ts";
import { NeuralPolicy } from "./src/policy/neural.ts";
import { NeuralNet } from "./src/neuralNet.ts";
import { buildFeatureVector, ACTIONS, FEATURE_SCHEMA } from "./src/features.ts";
import { ACTIONS as ACTION_NAMES } from "./src/features.ts";
import type { MatchOptions, SimPlayer } from "./src/types.ts";
import { syntheticTeams } from "./src/synthetic.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));

type Args = Record<string, string | boolean>;

const parseArgs = (argv: string[]): Args => {
	const out: Args = {};
	for (let i = 0; i < argv.length; i++) {
		const token = argv[i];
		if (token.startsWith("--")) {
			const key = token.slice(2);
			const next = argv[i + 1];
			if (next === undefined || next.startsWith("--")) {
				out[key] = true;
			} else {
				out[key] = next;
				i++;
			}
		}
	}
	return out;
};

const num = (value: string | boolean | undefined, fallback: number): number => {
	if (value === undefined || typeof value === "boolean") {
		return fallback;
	}
	const parsed = Number(value);
	return Number.isFinite(parsed) ? parsed : fallback;
};

const str = (value: string | boolean | undefined, fallback: string): string => {
	if (value === undefined || typeof value === "boolean") {
		return fallback;
	}
	return value;
};

const seedFor = (base: number, index: number): string => `zengm2d:${base}:${index}`;

const loadPolicy = (args: Args) => {
	const policyName = str(args.policy, "heuristic");
	const fallback = new HeuristicPolicy();
	if (policyName === "neural") {
		const weightsPath = str(args.weights, join(__dirname, "..", "ml", "models", "policy-v1", "weights", "weights.json"));
		if (!existsSync(weightsPath)) {
			// Mode degrade documente : le match reste jouable (spec section 14).
			console.error(`[zengm2d] modele absent (${weightsPath}) -> repli heuristic-v1`);
			return { policy: fallback, modelVersion: "none" };
		}
		const json = JSON.parse(readFileSync(weightsPath, "utf8"));
		const net = NeuralNet.fromJson(json);
		return { policy: new NeuralPolicy({ net, version: json.version ?? "1.0.0" }), modelVersion: `${json.name ?? "policy"}@${json.version ?? "1.0.0"}` };
	}
	return { policy: fallback, modelVersion: "none" };
};

const buildOptions = (index: number, args: Args, policyInfo: { policy: any; modelVersion: string }): MatchOptions => {
	const base = num(args["seed-base"], 1000);
	const { home, away } = syntheticTeams(num(args["league-seed"], 7), num(args["overall"], 60));
	return {
		seed: seedFor(base, index),
		home,
		away,
		policy: policyInfo.policy,
		modelVersion: policyInfo.modelVersion,
		recordTrajectory: args.trajectory === true || typeof args.trajectory === "string" ? (str(args.trajectory, "full") as any) : "none",
		league: { lid: 1, season: 2026, gid: index },
		recordFeatures: true,
	};
};

const runSimulate = (args: Args) => {
	const games = num(args.games, 10);
	const policyInfo = loadPolicy(args);
	const results = [];
	const times: number[] = [];
	let ticks = 0;
	for (let i = 0; i < games; i++) {
		const started = process.hrtime.bigint();
		const sim = new MatchSimulation(buildOptions(i, args, policyInfo));
		const result = sim.run();
		const elapsed = Number(process.hrtime.bigint() - started) / 1e6;
		times.push(elapsed);
		ticks += result.performance.ticks;
		result.performance.simMs = Math.round(elapsed * 100) / 100;
		results.push({
			matchIndex: i,
			seed: result.seed,
			score: result.score,
			overtimes: result.overtimes,
			simHash: result.simHash,
			policyId: result.policyId,
			policyFallbacks: result.policyFallbacks,
			simMs: Math.round(elapsed * 100) / 100,
			ticks: result.performance.ticks,
			decisions: result.performance.decisions,
			events: result.events.length,
		});
	}
	times.sort((a, b) => a - b);
	const median = times[Math.floor(times.length / 2)];
	const summary = {
		schema: "zengm2d.cli.simulate.v1",
		engineVersion: ENGINE_VERSION,
		games,
		medianSimMs: Math.round(median * 100) / 100,
		maxSimMs: Math.round(times[times.length - 1] * 100) / 100,
		medianTicks: Math.round(ticks / Math.max(1, games)),
		results,
	};
	if (args.json) {
		process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
	} else {
		console.log(`Moteur ${ENGINE_VERSION} — ${games} matchs`);
		console.log(`Temps median par match : ${summary.medianSimMs} ms (max ${summary.maxSimMs} ms)`);
		console.log(`Ticks median : ${summary.medianTicks}`);
		for (const r of results.slice(0, 5)) {
			console.log(`  #${r.matchIndex} ${r.score[0]}-${r.score[1]} OT${r.overtimes} ${r.simHash.slice(0, 22)}… (${r.simMs} ms)`);
		}
	}
};

const runGenerateDataset = (args: Args) => {
	const games = num(args.games, 50);
	const out = str(args.out, join(__dirname, "..", "ml", "data", "raw", "dataset.jsonl"));
	const stride = Math.max(1, Math.round(num(args.stride, 24)));
	const lines: string[] = [];
	let samples = 0;
	let totalDecisions = 0;

	for (let g = 0; g < games; g++) {
		const policy = new HeuristicPolicy();
		const sim = new MatchSimulation(
			buildOptions(g, { ...args, policy: "heuristic" }, { policy, modelVersion: "none" }),
		);
		const bucket: Array<Record<string, unknown>> = [];
		const original = policy.decide.bind(policy);
		policy.decide = (view: any) => {
			const decision = original(view);
			totalDecisions++;
			// On ne conserve que les points de decision ou un tir est possible :
			// ce sont les decisions strategiques (les phases de simple montee de
			// balle n'apportent aucune information discriminante).
			const canShoot = view.actionMask.slice(3, 7).some((value: number) => value === 1);
			// Les decisions "continuer a jouer" sont majoritaires a l'extreme
			// (95 %) : on les sous-echantillonne pour que le modele apprenne
			// quelque chose d'utile sur les decisions rares mais decisives.
			const keep =
				decision[0].action !== "DRIBBLE_TO" || (view.tick + g * 977) % Math.max(1, stride) === 0;
			if (canShoot && keep) {
				const label = new Array(ACTIONS.length).fill(0);
				const index = ACTIONS.indexOf(decision[0].action);
				if (index >= 0) {
					label[index] = 1;
				}
				bucket.push({
					schema: "zengm2d.sample.v1",
					gameIndex: g,
					seed: sim.opts.seed,
					tick: view.tick,
					period: view.period,
					shotClock: Math.round(view.shotClock * 100) / 100,
					possession: view.possession,
					possessionElapsed: Math.round(view.possessionElapsed * 100) / 100,
					plannedShotAt: Math.round(view.plannedShotAt * 100) / 100,
					features: view.features.map((v: number) => Math.round(v * 1e5) / 1e5),
					label,
					action: decision[0].action,
					mask: view.actionMask,
				});
			}
			return decision;
		};
		const result = sim.run();
		const segments = possessionSegments(result.events);
		for (const sample of bucket) {
			sample.possessionPoints = pointsInSegment(segments, sample.tick as number, sample.possession as number);
			sample.scoreFinal = result.score;
			lines.push(JSON.stringify(sample));
			samples++;
		}
	}

	writeFileSync(out, `${lines.join("\n")}\n`);
	console.log(`Dataset ecrit : ${out}`);
	console.log(`Matchs : ${games}, echantillons : ${samples} (sur ${totalDecisions} decisions ; sous-echantillonnage 1/${stride} des actions "continuer")`);
	console.log(`Features : ${FEATURE_SCHEMA} (${ACTIONS.length} actions)`);
};

/**
 * Segments de possession : chaque INBOUND ouvre un segment, ferme par le
 * prochain INBOUND. Sert a etiqueter la valeur d'une possession (tache T2).
 */
const possessionSegments = (events: Array<{ type: string; tick: number; team: number | null; data?: Record<string, unknown> }>) => {
	const segments: Array<{ start: number; end: number; team: number; points: number }> = [];
	for (let i = 0; i < events.length; i++) {
		const event = events[i];
		if (event.type !== "INBOUND" || event.team === null) {
			continue;
		}
		let end = events[events.length - 1].tick;
		for (let j = i + 1; j < events.length; j++) {
			if (events[j].type === "INBOUND") {
				end = events[j].tick;
				break;
			}
		}
		let points = 0;
		for (let j = i; j < events.length; j++) {
			const candidate = events[j];
			if (candidate.tick >= end) {
				break;
			}
			if (candidate.type === "MAKE" && candidate.team === event.team) {
				points += (candidate.data?.value as number) ?? 0;
			}
		}
		segments.push({ start: event.tick, end, team: event.team, points });
	}
	return segments;
};

const pointsInSegment = (segments: Array<{ start: number; end: number; team: number; points: number }>, tick: number, team: number): number => {
	for (const segment of segments) {
		if (tick >= segment.start && tick < segment.end && segment.team === team) {
			return segment.points;
		}
	}
	return 0;
};

const runReplay = (args: Args) => {
	const seed = str(args.seed, "zengm2d:1000:0");
	const policyInfo = loadPolicy(args);
	const a = simulateMatch({ ...buildOptions(0, { ...args, "seed-base": 1000 }, policyInfo), seed });
	const b = simulateMatch({ ...buildOptions(0, { ...args, "seed-base": 1000 }, policyInfo), seed });
	const identical = a.simHash === b.simHash;
	console.log(JSON.stringify({ seed, hashA: a.simHash, hashB: b.simHash, identical }, null, 2));
	if (!identical) {
		process.exitCode = 1;
	}
};

const main = () => {
	const [command, ...rest] = process.argv.slice(2);
	const args = parseArgs(rest);
	switch (command) {
		case "simulate":
			runSimulate(args);
			break;
		case "generate-dataset":
			runGenerateDataset(args);
			break;
		case "replay":
			runReplay(args);
			break;
		default:
			console.log("Usage : node cli.ts <simulate|generate-dataset|replay> [options]");
			process.exitCode = 1;
	}
};

void (0 as unknown as SimPlayer);
main();
