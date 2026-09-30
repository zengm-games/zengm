/**
 * CLI du moteur (spec sections 12.3 et 15).
 *
 *   node cli.ts simulate --games 20 --seed-base 1000 [--policy heuristic|neural] [--json]
 *   node cli.ts simulate --games 1 --trajectory 8 --trajectory-out demo/trajectory.json
 *   node cli.ts generate-dataset --games 50 --seed-base 1000 --out data.jsonl
 *   node cli.ts report --games 50 --seed-base 1000
 *   node cli.ts replay --seed S --match-index 3
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	MatchSimulation,
	simulateMatch,
	ENGINE_VERSION,
} from "./src/simulation.ts";
import { HeuristicPolicy } from "./src/policy/heuristic.ts";
import { NeuralPolicy } from "./src/policy/neural.ts";
import { NeuralNet } from "./src/neuralNet.ts";
import { ACTIONS, FEATURE_SCHEMA, isShootAction } from "./src/features.ts";
import { Rng } from "./src/rng.ts";
import type { MatchOptions } from "./src/types.ts";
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

const seedFor = (base: number, index: number): string =>
	`zengm2d:${base}:${index}`;

/**
 * Charge une politique : `heuristic`, ou `neural` (+ chemin de poids).
 * `suffix` permet des politiques par camp : `--policy-home neural
 * --weights-home path` ; sans suffixe on lit `--policy` / `--weights`.
 */
const loadPolicy = (args: Args, suffix = "") => {
	const pick = (key: string) => args[suffix ? `${key}-${suffix}` : key];
	const policyName = str(
		pick("policy") as string | boolean,
		suffix ? "" : str(args.policy, "heuristic"),
	);
	const fallback = new HeuristicPolicy();
	if (
		policyName === "neural" ||
		(suffix && typeof pick("weights") === "string")
	) {
		const weightsPath = str(
			pick("weights") as string | boolean,
			join(
				__dirname,
				"..",
				"ml",
				"models",
				"policy-v4",
				"weights",
				"weights.json",
			),
		);
		if (!existsSync(weightsPath)) {
			// Mode degrade documente : le match reste jouable (spec section 14).
			console.error(
				`[zengm2d] modele absent (${weightsPath}) -> repli heuristic-v1`,
			);
			return { policy: fallback, modelVersion: "none" };
		}
		const json = JSON.parse(readFileSync(weightsPath, "utf8"));
		const net = NeuralNet.fromJson(json);
		return {
			policy: new NeuralPolicy({ net, version: json.version ?? "1.0.0" }),
			modelVersion: `${json.name ?? "policy"}@${json.version ?? "1.0.0"}`,
		};
	}
	if (suffix && !policyName) {
		return null;
	}
	return { policy: fallback, modelVersion: "none" };
};

const buildOptions = (
	index: number,
	args: Args,
	policyInfo: { policy: any; modelVersion: string },
	sidePolicies?: { home: any; away: any },
): MatchOptions => {
	const base = num(args["seed-base"], 1000);
	const { home, away } = syntheticTeams(
		num(args["league-seed"], 7),
		num(args["overall"], 60),
	);
	return {
		seed: seedFor(base, index),
		home,
		away,
		policy: policyInfo.policy,
		...(sidePolicies
			? { policyHome: sidePolicies.home, policyAway: sidePolicies.away }
			: {}),
		modelVersion: policyInfo.modelVersion,
		// `--trajectory` seul = full ; `--trajectory 8` = une frame sur 8 de ticks.
		recordTrajectory:
			args.trajectory === undefined
				? "none"
				: args.trajectory === true
					? "full"
					: Number.isFinite(Number(args.trajectory))
						? Number(args.trajectory)
						: str(args.trajectory, "full") === "none"
							? "none"
							: "full",
		league: { lid: 1, season: 2026, gid: index },
		recordFeatures: true,
	};
};

const runSimulate = (args: Args) => {
	const games = num(args.games, 10);
	const policyInfo = loadPolicy(args);
	// Politiques par camp (evaluation head-to-head) : --policy-home/--policy-away
	// (avec --weights-home/--weights-away).
	const homeInfo = loadPolicy(args, "home");
	const awayInfo = loadPolicy(args, "away");
	const sidePolicies =
		homeInfo && awayInfo
			? { home: homeInfo.policy, away: awayInfo.policy }
			: undefined;
	// Sans export, `--trajectory` ne sert a rien : les frames sont produites puis
	// jetees, et la demo rejoue donc un fichier fige. C'est ce qui rend le
	// mouvement du moteur verifiable a l'oeil.
	const trajectoryOut =
		typeof args["trajectory-out"] === "string" ? args["trajectory-out"] : null;
	if (trajectoryOut && !args.trajectory) {
		console.error("--trajectory-out demande --trajectory <full|entier>");
		process.exitCode = 1;
		return;
	}
	const results = [];
	const times: number[] = [];
	let ticks = 0;
	for (let i = 0; i < games; i++) {
		const started = process.hrtime.bigint();
		const sim = new MatchSimulation(
			buildOptions(i, args, policyInfo, sidePolicies),
		);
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
		if (trajectoryOut) {
			const frames = result.trajectory ?? [];
			const target =
				games === 1
					? trajectoryOut
					: trajectoryOut.replace(/\.json$/, `-${i}.json`);
			writeFileSync(target, JSON.stringify(frames));
			console.log(
				`Trajectoire : ${target} (${frames.length} frames, ${result.score[0]}-${result.score[1]})`,
			);
		}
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
		console.log(
			`Temps median par match : ${summary.medianSimMs} ms (max ${summary.maxSimMs} ms)`,
		);
		console.log(`Ticks median : ${summary.medianTicks}`);
		for (const r of results.slice(0, 5)) {
			console.log(
				`  #${r.matchIndex} ${r.score[0]}-${r.score[1]} OT${r.overtimes} ${r.simHash.slice(0, 22)}… (${r.simMs} ms)`,
			);
		}
	}
};

/**
 * Generation d'echantillons de decisions.
 *
 * Modes :
 *  - imitation (defaut) : rollout heuristique, etiquette = decision heuristique ;
 *  - DAgger : `--rollout-policy neural --weights <path>` — le modele conduit le
 *    match, l'heuristique etiquete les etats QUE LE MODELE VISITE (c'est
 *    precisement la correction du covariate shift documente dans
 *    reports/calibration-mouvement.md) ;
 *  - RL : `--label none --keep-all --rollout-policy neural --explore-epsilon E
 *    --learn-side home --mirror` — pas d'etiquette, toutes les decisions du
 *    cote apprenant sont conservees, avec recompense de possession et marge.
 */
const runGenerateDataset = (args: Args) => {
	const games = num(args.games, 50);
	const out = str(
		args.out,
		join(__dirname, "..", "ml", "data", "raw", "dataset.jsonl"),
	);
	const stride = Math.max(1, Math.round(num(args.stride, 24)));
	const rolloutName = str(args["rollout-policy"], "heuristic");
	const labelMode = str(args.label, "heuristic");
	const keepAll = args["keep-all"] === true;
	const learnSide = str(args["learn-side"], "both"); // both | home | away (+ --mirror)
	const mirror = args.mirror === true;
	const exploreEpsilon = num(args["explore-epsilon"], 0);
	const exploreTemperature = num(args["explore-temperature"], 1);
	const weightsPath = str(
		args.weights,
		join(
			__dirname,
			"..",
			"ml",
			"models",
			"policy-v4",
			"weights",
			"weights.json",
		),
	);

	const makeRollout = () => {
		if (rolloutName !== "neural") {
			return new HeuristicPolicy();
		}
		if (!existsSync(weightsPath)) {
			throw new Error(`poids absents pour le rollout : ${weightsPath}`);
		}
		const json = JSON.parse(readFileSync(weightsPath, "utf8"));
		return new NeuralPolicy({
			net: NeuralNet.fromJson(json),
			version: json.version ?? "1.0.0",
			explore:
				exploreEpsilon > 0
					? { epsilon: exploreEpsilon, temperature: exploreTemperature }
					: null,
		});
	};

	const lines: string[] = [];
	let samples = 0;
	let totalDecisions = 0;

	// Variantes miroir : la meme graine, apprenant a domicile puis a
	// l'exterieur, pour annuler l'avantage du terrain dans les recompenses.
	const variants = mirror && learnSide !== "both" ? [0, 1] : [0];

	for (let g = 0; g < games; g++) {
		for (const variant of variants) {
			const rollout = makeRollout();
			const labeler = new HeuristicPolicy();
			const learnerSide: 0 | 1 =
				learnSide === "home"
					? ((variant === 0 ? 0 : 1) as 0 | 1)
					: learnSide === "away"
						? ((variant === 0 ? 1 : 0) as 0 | 1)
						: (0 as 0 | 1);
			const sidePolicies =
				learnSide === "both"
					? undefined
					: learnSide === "home"
						? variant === 0
							? { home: rollout, away: new HeuristicPolicy() }
							: { home: new HeuristicPolicy(), away: rollout }
						: variant === 0
							? { home: new HeuristicPolicy(), away: rollout }
							: { home: rollout, away: new HeuristicPolicy() };
			const sim = new MatchSimulation(
				buildOptions(
					g,
					{
						...args,
						policy: rolloutName === "neural" ? "neural" : "heuristic",
						weights: weightsPath,
					},
					{
						policy: rollout,
						modelVersion: rolloutName === "neural" ? "rollout" : "none",
					},
					sidePolicies,
				),
			);
			const bucket: Array<Record<string, unknown>> = [];
			const original = rollout.decide.bind(rollout);
			rollout.decide = (view: any) => {
				// Le canal rng de la vue est partage et consommable : on prend son
				// etat AVANT le rollout pour l'etiqueter ensuite sur une copie, de
				// sorte que l'heuristique etiqueteuse voie exactement le flux
				// qu'elle aurait eu seule (sinon le branchement `rng.bool(0.3)`
				// pourrait diverger entre etiquette et action reellement jouee).
				const rngState = view.rng.state();
				const decision = original(view);
				totalDecisions++;
				// En mode par camp, on ne conserve que les decisions de l'apprenant.
				if (sidePolicies && view.possession !== learnerSide) {
					return decision;
				}
				// L'etiquette DAgger vient de l'heuristique sur l'etat VISITE par le
				// modele (correction du covariate shift documentee dans
				// reports/calibration-mouvement.md).
				const labelDecision =
					labelMode === "heuristic"
						? labeler.decide({ ...view, rng: new Rng(rngState) })[0]
						: null;
				const taken = decision[0];
				// On ne conserve que les points de decision ou un tir est possible :
				// ce sont les decisions strategiques (les phases de simple montee de
				// balle n'apportent aucune information discriminante).
				const canShoot = view.actionMask.some(
					(value: number, index: number) =>
						value === 1 && isShootAction(ACTIONS[index]),
				);
				// Les decisions "continuer a jouer" sont majoritaires a l'extreme
				// (95 %) : on les sous-echantillonne pour que le modele apprenne
				// quelque chose d'utile sur les decisions rares mais decisives.
				const reference = labelDecision ?? taken;
				const keep =
					reference.action !== "DRIBBLE_TO" ||
					(view.tick + g * 977) % Math.max(1, stride) === 0;
				if ((keepAll || (canShoot && keep)) && view.features.length > 0) {
					const sample: Record<string, unknown> = {
						schema: "zengm2d.sample.v2",
						gameIndex: g,
						variant,
						learnSide: sidePolicies ? learnerSide : undefined,
						seed: sim.opts.seed,
						tick: view.tick,
						period: view.period,
						shotClock: Math.round(view.shotClock * 100) / 100,
						possession: view.possession,
						possessionElapsed: Math.round(view.possessionElapsed * 100) / 100,
						plannedShotAt: Math.round(view.plannedShotAt * 100) / 100,
						features: view.features.map(
							(v: number) => Math.round(v * 1e5) / 1e5,
						),
						mask: view.actionMask,
						takenAction: taken.action,
						takenIndex: ACTIONS.indexOf(taken.action),
					};
					if (labelDecision) {
						const label = new Array(ACTIONS.length).fill(0);
						const index = ACTIONS.indexOf(labelDecision.action);
						if (index >= 0) {
							label[index] = 1;
						}
						sample.label = label;
						// Compatibilite imitation : `action` = etiquette (historique).
						sample.action = labelDecision.action;
					}
					bucket.push(sample);
				}
				return decision;
			};
			const result = sim.run();
			const segments = possessionSegments(result.events);
			for (const sample of bucket) {
				const possessionPoints = pointsInSegment(
					segments,
					sample.tick as number,
					sample.possession as number,
				);
				sample.possessionPoints = possessionPoints;
				sample.scoreFinal = result.score;
				// Recompenses depuis le point de vue du decideur (RL dense).
				const side = sample.possession as number;
				sample.margin =
					(result.score[side] - result.score[side === 0 ? 1 : 0]) / 10;
				lines.push(JSON.stringify(sample));
				samples++;
			}
		}
	}

	writeFileSync(out, `${lines.join("\n")}\n`);
	console.log(`Dataset ecrit : ${out}`);
	console.log(
		`Matchs : ${games}${variants.length > 1 ? " x2 (miroir)" : ""}, echantillons : ${samples} (sur ${totalDecisions} decisions${keepAll ? ", tout conserve" : ` ; sous-echantillonnage 1/${stride} des actions "continuer"`})`,
	);
	console.log(`Features : ${FEATURE_SCHEMA} (${ACTIONS.length} actions)`);
};

/**
 * Segments de possession : chaque INBOUND ouvre un segment, ferme par le
 * prochain INBOUND. Sert a etiqueter la valeur d'une possession (tache T2) et
 * la recompense possessionnelle du RL.
 *
 * Regle d'appartenance par ORDRE du journal, pas par tick : un panier au
 * buzzer, ses lancers francs et l'INBOUND suivant partagent le meme tick, et
 * la comparaison de ticks rendait le MAKE final invisible — la possession qui
 * marquait valait alors 0 (MAE de T2 au niveau de la baseline dans les
 * datasets v1..v3, corrigee ici).
 */
const possessionSegments = (
	events: Array<{
		type: string;
		tick: number;
		team: number | null;
		data?: Record<string, unknown>;
	}>,
) => {
	const segments: Array<{
		start: number;
		end: number;
		team: number;
		points: number;
	}> = [];
	for (let i = 0; i < events.length; i++) {
		const event = events[i];
		if (event.type !== "INBOUND" || event.team === null) {
			continue;
		}
		let endIndex = events.length;
		for (let j = i + 1; j < events.length; j++) {
			if (events[j].type === "INBOUND") {
				endIndex = j;
				break;
			}
		}
		let points = 0;
		for (let j = i + 1; j < endIndex; j++) {
			const candidate = events[j];
			if (candidate.type === "MAKE" && candidate.team === event.team) {
				points += (candidate.data?.value as number) ?? 0;
			}
		}
		segments.push({
			start: event.tick,
			end:
				endIndex < events.length
					? events[endIndex].tick
					: events[events.length - 1].tick + 1,
			team: event.team,
			points,
		});
	}
	return segments;
};

const pointsInSegment = (
	segments: Array<{ start: number; end: number; team: number; points: number }>,
	tick: number,
	team: number,
): number => {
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
	const a = simulateMatch({
		...buildOptions(0, { ...args, "seed-base": 1000 }, policyInfo),
		seed,
	});
	const b = simulateMatch({
		...buildOptions(0, { ...args, "seed-base": 1000 }, policyInfo),
		seed,
	});
	const identical = a.simHash === b.simHash;
	console.log(
		JSON.stringify(
			{ seed, hashA: a.simHash, hashB: b.simHash, identical },
			null,
			2,
		),
	);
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
			console.log(
				"Usage : node cli.ts <simulate|generate-dataset|replay> [options]",
			);
			process.exitCode = 1;
	}
};

main();
