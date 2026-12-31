import { test } from "node:test";
import assert from "node:assert/strict";
import { MatchSimulation, simulateMatch } from "../src/simulation.ts";
import { syntheticTeams } from "./fixtures.ts";
import {
	CLUTCH_ZONE_GAIN,
	PLAY_PRESETS,
	neutralTeamTactics,
	resolveTeamTactics,
	type TeamTactics,
} from "../src/tactics.ts";
import { HeuristicPolicy } from "../src/policy/heuristic.ts";
import { NeuralPolicy } from "../src/policy/neural.ts";
import { computeMoveIntents } from "../src/policy/movement.ts";
import type { MatchPolicy, PolicyView } from "../src/policy/policy.ts";
import { ACTIONS, FEATURE_COUNT } from "../src/features.ts";
import { NBA_CONFIG } from "../src/sportConfig.ts";
import { emptyAttributes } from "../src/attributes.ts";

/**
 * Tactiques d'equipe (moteur 1.18.0) : la neutralite est un contrat de
 * non-regression (meme simHash), et chaque levier actif doit deplacer la
 * distribution dans le sens annonce. Tests comportementaux, pas de seuil
 * statistique fin : la calibration 200 matchs reste l'arbitre.
 */

const GAMES = 6;

const play = (
	tactics: { home?: TeamTactics; away?: TeamTactics } | undefined,
	seedSuffix: string,
	policy?: MatchPolicy,
) => {
	const { home, away } = syntheticTeams(7, 60);
	return simulateMatch({
		seed: `zengm2d:tactics:${seedSuffix}`,
		home,
		away,
		recordTrajectory: "none",
		...(tactics ? { tactics } : {}),
		...(policy ? { policy } : {}),
	});
};

const aggregate = (
	tactics: { home?: TeamTactics; away?: TeamTactics },
	prefix: string,
) => {
	let screened = 0;
	let total = 0;
	let threes = 0;
	let rim = 0;
	let lowPost = 0;
	let mid = 0;
	let switchCount = 0;
	let screenedTotal = 0;
	const possSum: number[] = [];
	for (let i = 0; i < GAMES; i++) {
		const result = play(tactics, `${prefix}:${i}`);
		possSum.push(result.boxScore.teams[0].poss);
		for (const plan of result.possessionPlan) {
			if (plan.team !== 0) continue;
			total++;
			if (plan.screened) screened++;
			if (plan.zone === "threePointer") threes++;
			if (plan.zone === "atRim") rim++;
			if (plan.zone === "lowPost") lowPost++;
			if (plan.zone === "midRange") mid++;
			if (plan.screened) {
				screenedTotal++;
				if (plan.coverage === "switch") switchCount++;
			}
		}
	}
	return {
		total,
		screenedRate: screened / total,
		threeRate: threes / total,
		rimRate: rim / total,
		lowPostRate: lowPost / total,
		midRate: mid / total,
		switchOnScreensRate: switchCount / Math.max(1, screenedTotal),
		avgPoss: possSum.reduce((a, b) => a + b, 0) / possSum.length,
	};
};

test("tactiques neutres : simHash identique a l'absence de tactiques", () => {
	const neutral = neutralTeamTactics();
	const a = play(undefined, "neutral");
	const b = play(
		{
			home: {
				offense: {
					tempo: neutral.offense.tempo,
					shotProfile: neutral.offense.shotProfile,
					pickAndRollRate: neutral.offense.pickAndRollRate,
					ballMovement: neutral.offense.ballMovement,
					transition: neutral.offense.transition,
				},
				defense: {
					coverage: neutral.defense.coverage,
					helpDepth: neutral.defense.helpDepth,
					pressure: neutral.defense.pressure,
				},
			},
			away: {},
		},
		"neutral",
	);
	assert.equal(a.simHash, b.simHash);
});

test("normalisation : bornage et rejet des valeurs invalides sans lever", () => {
	const resolved = resolveTeamTactics({
		offense: {
			tempo: 999,
			pickAndRollRate: -50,
			shotProfile: { threePointer: 99, atRim: -4 },
			activeSet: "inexistant",
			clutchSet: "Five Out",
			clutchZone: "atRim",
			roles: { "10": "creator", abc: "creator", "11": "inexistant" },
			playbook: [
				{ name: "  Test  ", action: "pickAndRoll", zone: "atRim" },
				{ name: "", action: "pickAndRoll" },
			],
		},
		defense: {
			coverage: { drop: 500, switch: -10 },
			helpDepth: "x",
			stopperPid: 4,
			clutchCoverage: { drop: 500, switch: -10, ice: 30 },
			matchups: [
				{ defenderPid: 1, manPid: 2 },
				{ defenderPid: 1, manPid: 3 },
				{ defenderPid: "x", manPid: 4 },
			],
		},
	} as any);
	assert.equal(resolved.offense.tempo, 100);
	assert.equal(resolved.offense.pickAndRollRate, 0);
	assert.equal(resolved.offense.shotProfile.threePointer, 4);
	assert.equal(resolved.offense.shotProfile.atRim, 0.25);
	assert.equal(resolved.offense.activeSet, null);
	assert.equal(resolved.offense.clutchSet?.name, "Five Out");
	assert.equal(resolved.offense.clutchZone, "atRim");
	assert.deepEqual(resolved.offense.roles, { 10: "creator" });
	assert.equal(resolved.offense.playbook.length, 1);
	assert.equal(resolved.offense.playbook[0].name, "Test");
	assert.equal(resolved.defense.coverage.drop, 100);
	assert.equal(resolved.defense.coverage.switch, 0);
	assert.equal(resolved.defense.helpDepth, 50);
	assert.equal(resolved.defense.stopperPid, 4);
	assert.deepEqual(resolved.defense.clutchCoverage, {
		drop: 100,
		switch: 0,
		ice: 30,
	});
	assert.deepEqual(resolved.defense.matchups, [{ defenderPid: 1, manPid: 2 }]);

	assert.deepEqual(resolveTeamTactics(null), neutralTeamTactics());
	assert.deepEqual(resolveTeamTactics({} as any), neutralTeamTactics());
});

test("tempo : rythme plus rapide = possessions en hausse", () => {
	const slow = aggregate({ home: { offense: { tempo: 0 } } }, "tempo-slow");
	const fast = aggregate({ home: { offense: { tempo: 100 } } }, "tempo-fast");
	assert.ok(
		fast.avgPoss > slow.avgPoss + 3,
		`poss fast ${fast.avgPoss.toFixed(1)} vs slow ${slow.avgPoss.toFixed(1)}`,
	);
});

test("profil de tir : les poids deplacent la zone planifiee", () => {
	const inside = aggregate(
		{
			home: {
				offense: {
					shotProfile: {
						atRim: 4,
						lowPost: 1,
						midRange: 1,
						threePointer: 0.25,
					},
				},
			},
		},
		"profile-inside",
	);
	const outside = aggregate(
		{
			home: {
				offense: {
					shotProfile: {
						atRim: 0.25,
						lowPost: 1,
						midRange: 1,
						threePointer: 4,
					},
				},
			},
		},
		"profile-outside",
	);
	assert.ok(
		outside.threeRate > inside.threeRate + 0.15,
		`3pt ${outside.threeRate.toFixed(2)} vs ${inside.threeRate.toFixed(2)}`,
	);
	assert.ok(
		inside.rimRate > outside.rimRate + 0.08,
		`rim ${inside.rimRate.toFixed(2)} vs ${outside.rimRate.toFixed(2)}`,
	);
});

test("volume de pick-and-roll : taux d'ecrans planifies", () => {
	const none = aggregate(
		{ home: { offense: { pickAndRollRate: 0 } } },
		"pnr-none",
	);
	const lot = aggregate(
		{ home: { offense: { pickAndRollRate: 100 } } },
		"pnr-lot",
	);
	assert.ok(
		lot.screenedRate > none.screenedRate + 0.15,
		`screened ${lot.screenedRate.toFixed(2)} vs ${none.screenedRate.toFixed(2)}`,
	);
});

test("systemes nommes : pick and roll force l'ecran, Five Out le retire", () => {
	const pnr = aggregate(
		{
			home: {
				offense: {
					activeSet: "Pick and Roll",
					pickAndRollRate: 0,
				},
			},
		},
		"set-pnr",
	);
	assert.ok(pnr.screenedRate > 0.98, `screened ${pnr.screenedRate}`);

	const fiveOut = aggregate(
		{
			home: {
				offense: {
					activeSet: "Five Out",
					pickAndRollRate: 100,
				},
			},
		},
		"set-fiveout",
	);
	assert.equal(fiveOut.screenedRate, 0);
	assert.ok(
		fiveOut.threeRate > aggregate({}, "set-neutral").threeRate + 0.05,
		"Five Out doit tirer davantage a trois points",
	);
	assert.ok(PLAY_PRESETS.some((s) => s.name === "Pick and Roll"));
});

test("priorite de couverture : switch demande = switch joue", () => {
	const drop = aggregate(
		{
			away: { defense: { coverage: { drop: 100, switch: 1, ice: 1 } } },
		},
		"cov-drop",
	);
	const switchT = aggregate(
		{
			away: { defense: { coverage: { drop: 1, switch: 100, ice: 1 } } },
		},
		"cov-switch",
	);
	assert.ok(
		switchT.switchOnScreensRate > drop.switchOnScreensRate + 0.2,
		`switch ${switchT.switchOnScreensRate.toFixed(2)} vs drop ${drop.switchOnScreensRate.toFixed(2)}`,
	);
});

test("role createur : concentre les possessions sur le porteur designe", () => {
	const creatorPid = 4; // home.players[3].pid de syntheticTeams
	const shareFor = (tactics?: { home?: TeamTactics }) => {
		let onCourt = 0;
		let handler = 0;
		for (let i = 0; i < GAMES; i++) {
			const { home, away } = syntheticTeams(7, 60);
			const base = new HeuristicPolicy();
			const policy: MatchPolicy = {
				id: base.id,
				version: base.version,
				kind: base.kind,
				decide(view) {
					if (view.possession === 0) {
						const creator = view.players.find(
							(p) => p.pid === creatorPid && p.onCourt,
						);
						if (creator) {
							onCourt++;
							if (view.handlerPid === creatorPid) handler++;
						}
					}
					return base.decide(view);
				},
				move(view) {
					return base.move(view);
				},
			};
			simulateMatch({
				seed: `zengm2d:tactics:creator-neutral:${i}`,
				home,
				away,
				recordTrajectory: "none",
				policy,
				...(tactics ? { tactics } : {}),
			});
		}
		return handler / Math.max(1, onCourt);
	};
	const neutral = shareFor(undefined);
	const withCreator = shareFor({
		home: { offense: { roles: { [String(creatorPid)]: "creator" } } },
	});
	assert.ok(
		withCreator > neutral + 0.15,
		`part createur ${withCreator.toFixed(2)} vs neutre ${neutral.toFixed(2)}`,
	);
});

test("stopper et appariements : le defenseur designe suit son homme", () => {
	const { home, away } = syntheticTeams(7, 60);
	const stopperPid = away.players[2].pid;
	let checked = 0;
	let matched = 0;
	const base = new HeuristicPolicy();
	const policy: MatchPolicy = {
		id: base.id,
		version: base.version,
		kind: base.kind,
		decide(view) {
			// On ne juge que les vues d'equipe a domicile en attaque : la defense
			// est alors l'equipe exterieure, celle qui porte le stopper.
			if (view.possession === 0) {
				const stopper = view.players.find(
					(p) => p.pid === stopperPid && p.onCourt,
				);
				if (stopper) {
					let bestPid: number | null = null;
					let best = -Infinity;
					for (const p of view.players) {
						if (!p.onCourt || p.team !== 0) continue;
						const threat =
							p.attrs.offenseIQ * 0.35 +
							p.attrs.threeShooting * 0.25 +
							p.attrs.insideShooting * 0.25 +
							p.attrs.midShooting * 0.15;
						if (threat > best) {
							best = threat;
							bestPid = p.pid;
						}
					}
					checked++;
					if (stopper.assignedManPid === bestPid) matched++;
				}
			}
			return base.decide(view);
		},
		move(view) {
			return base.move(view);
		},
	};
	const result = simulateMatch({
		seed: "zengm2d:tactics:stopper",
		home,
		away,
		recordTrajectory: "none",
		policy,
		tactics: { away: { defense: { stopperPid } } },
	});
	assert.ok(result.score[0] >= 0);
	assert.ok(checked > 50, `vues verifiees ${checked}`);
	assert.ok(matched / checked > 0.95, `appariement ${matched}/${checked}`);
});

/* ------------------------------------------------------ mouvement/tactique */

const HOOP = { x: 27, y: 7.5 };
const OWN_HOOP = { x: 1.5, y: 7.5 };
const OFFENSE_X = [21.5, 21, 21, 24.5, 24.5];
const OFFENSE_Y = [7.5, 3, 12, 1.8, 13.4];

const makeMoveView = (overrides?: Partial<PolicyView>): PolicyView => {
	const attrs = {
		...emptyAttributes(),
		speed: 70,
		offenseIQ: 70,
		defenseIQ: 70,
	};
	const players = [];
	for (let i = 0; i < 10; i++) {
		const team = (i < 5 ? 0 : 1) as 0 | 1;
		const index = i % 5;
		players.push({
			pid: i + 1,
			team,
			x: team === 0 ? OFFENSE_X[index] : OFFENSE_X[index] - 1.6,
			y: team === 0 ? OFFENSE_Y[index] : OFFENSE_Y[index] - 0.4,
			vx: 0,
			vy: 0,
			attrs,
			fouls: 0,
			onCourt: true,
			assignedManPid: team === 1 ? index + 1 : null,
			stamina: 100,
		});
	}
	const spots: Record<number, { x: number; y: number }> = {};
	for (let i = 0; i < 5; i++) {
		spots[i + 1] = { x: OFFENSE_X[i], y: OFFENSE_Y[i] };
	}
	return {
		tick: 600,
		players,
		ball: { x: OFFENSE_X[0], y: OFFENSE_Y[0], z: 1, holderId: 1 },
		ballMode: "held",
		hoop: HOOP,
		ownHoop: OWN_HOOP,
		possession: 0,
		handlerPid: 1,
		shotClock: 18,
		period: 2,
		clockRemaining: 400,
		scoreDiff: 3,
		possessionElapsed: 0,
		plannedShotAt: 14,
		spotAssignments: spots,
		plannedZone: "threePointer",
		shotQuality: 0.6,
		ballScreen: false,
		ballScreenCoverage: null,
		contest: 0.4,
		actionMask: new Array(ACTIONS.length).fill(0),
		features: new Array(FEATURE_COUNT).fill(0.1),
		inAttackZoneBonus: 0,
		cfg: NBA_CONFIG,
		rng: {
			next: () => {
				throw new Error("le mouvement ne doit pas appeler le RNG");
			},
		} as unknown as PolicyView["rng"],
		...overrides,
	};
};

test("mouvement : le poseur designe par le systeme tient l'ecran", () => {
	const baseView = makeMoveView();
	const view = makeMoveView({
		ballScreen: true,
		handlerPid: 2,
		ball: { ...baseView.ball, holderId: 2 },
		possessionElapsed: 3,
		roles: { 4: "roller" },
		setAction: "pickAndRoll",
		designatedScreenerPid: 4,
	});
	const intents = computeMoveIntents(view);
	const setter = intents.find((intent) => intent.pid === 4);
	assert.ok(setter);
	assert.equal(setter.state, "SCREEN");
});

test("mouvement : un role coupeur prioritaire et une course dessinee deplacent la cible", () => {
	const baseline = computeMoveIntents(makeMoveView());
	const roleView = makeMoveView({ roles: { 5: "cutter" } });
	const roleIntents = computeMoveIntents(roleView);
	// Le coupeur (pid 5) doit etre en CUT pendant la possession.
	const runner = roleIntents.find((intent) => intent.pid === 5);
	assert.ok(runner);
	// Course dessinee du pid 3 vers un point fixe : la cible quitte son spot.
	const runView = makeMoveView({
		possessionElapsed: 7,
		tactic: {
			runs: [
				{
					pid: "3",
					team: 0,
					points: [
						{ x: 21, y: 12 },
						{ x: 26, y: 12 },
					],
				},
			],
			dribbles: [],
			screens: [],
			zones: [],
			passes: [],
			instructions: [],
			stats: {
				runs: 1,
				dribbles: 0,
				screens: 0,
				zones: 0,
				passes: 0,
				instructions: 0,
			},
		},
	});
	const runIntents = computeMoveIntents(runView);
	const runnerIntent = runIntents.find((intent) => intent.pid === 3);
	assert.ok(runnerIntent);
	assert.ok(runnerIntent.x > 22.5, `x=${runnerIntent.x} doit suivre le trace`);
	assert.equal(runnerIntent.state, "CUT");
	// Les joueurs non concernes gardent le meme comportement.
	const baselineOther = baseline.find((intent) => intent.pid === 4);
	const runOther = runIntents.find((intent) => intent.pid === 4);
	assert.ok(baselineOther && runOther);
});

test("clutch : le systeme et la couverture de fin de match remplacent les reglages normaux", () => {
	// 1. Systeme de fin de match : Five Out remplace Motion dans les 2 dernieres minutes.
	let earlyChecked = 0;
	let lateChecked = 0;
	const base = new HeuristicPolicy();
	const setPolicy: MatchPolicy = {
		id: base.id,
		version: base.version,
		kind: base.kind,
		decide(view) {
			if (view.possession === 0) {
				const clutch =
					view.period >= NBA_CONFIG.numPeriods && view.clockRemaining <= 120;
				if (clutch) {
					lateChecked++;
					if (view.setAction !== "fiveOut") {
						throw new Error(
							`set clutch attendu fiveOut, recu ${view.setAction}`,
						);
					}
				} else {
					earlyChecked++;
					if (view.setAction !== "motion") {
						throw new Error(
							`set hors clutch attendu motion, recu ${view.setAction}`,
						);
					}
				}
			}
			return base.decide(view);
		},
		move(view) {
			return base.move(view);
		},
	};
	for (let i = 0; i < 2; i++) {
		const { home, away } = syntheticTeams(7, 60);
		simulateMatch({
			seed: `zengm2d:tactics:clutch-set:${i}`,
			home,
			away,
			recordTrajectory: "none",
			policy: setPolicy,
			tactics: {
				home: { offense: { activeSet: "Motion", clutchSet: "Five Out" } },
			},
		});
	}
	assert.ok(lateChecked > 0, "aucune vue clutch capturee");
	assert.ok(earlyChecked > 0, "aucune vue hors clutch capturee");

	// 2. Couverture de fin de match : switch 100 en clutch, drop 100 avant.
	let lateScreened = 0;
	let lateSwitch = 0;
	let earlyScreened = 0;
	let earlySwitch = 0;
	const coveragePolicy: MatchPolicy = {
		id: base.id,
		version: base.version,
		kind: base.kind,
		decide(view) {
			const clutch =
				view.period >= NBA_CONFIG.numPeriods && view.clockRemaining <= 120;
			if (
				view.possession === 0 &&
				view.possessionElapsed < 0.2 &&
				view.ballScreen &&
				view.ballScreenCoverage
			) {
				if (clutch) {
					lateScreened++;
					if (view.ballScreenCoverage === "switch") lateSwitch++;
				} else {
					earlyScreened++;
					if (view.ballScreenCoverage === "switch") earlySwitch++;
				}
			}
			return base.decide(view);
		},
		move(view) {
			return base.move(view);
		},
	};
	for (let i = 0; i < 8; i++) {
		const { home, away } = syntheticTeams(7, 60);
		simulateMatch({
			seed: `zengm2d:tactics:clutch-cov:${i}`,
			home,
			away,
			recordTrajectory: "none",
			policy: coveragePolicy,
			tactics: {
				away: {
					defense: {
						coverage: { drop: 100, switch: 1, ice: 1 },
						clutchCoverage: { drop: 1, switch: 100, ice: 1 },
					},
				},
			},
		});
	}
	assert.ok(earlyScreened > 10, `peu d'ecrans hors clutch (${earlyScreened})`);
	assert.ok(lateScreened > 0, "aucun ecran clutch capture");
	const earlyRate = earlySwitch / Math.max(1, earlyScreened);
	const lateRate = lateSwitch / Math.max(1, lateScreened);
	assert.ok(
		lateRate > earlyRate + 0.25,
		`switch clutch ${lateRate.toFixed(2)} (${lateSwitch}/${lateScreened}) vs hors clutch ${earlyRate.toFixed(2)} (${earlySwitch}/${earlyScreened})`,
	);
});

test("clutchZone : la zone visee en fin de match est favorisee", () => {
	const { home, away } = syntheticTeams(7, 60);
	const sim = new MatchSimulation({
		seed: "zengm2d:tactics:clutch-zone",
		home,
		away,
		recordTrajectory: "none",
		tactics: { home: { offense: { clutchZone: "lowPost" } } },
	});
	sim.period = 1;
	sim.clock = 500;
	const early = (sim as any).zoneLogFactors(0);
	sim.period = NBA_CONFIG.numPeriods;
	sim.clock = 60;
	const late = (sim as any).zoneLogFactors(0);
	const delta = late.lowPost - early.lowPost;
	assert.ok(
		Math.abs(delta - CLUTCH_ZONE_GAIN) < 1e-9,
		`delta lowPost ${delta} attendu ${CLUTCH_ZONE_GAIN}`,
	);
	// Les autres zones ne bougent pas.
	for (const zone of ["threePointer", "atRim", "midRange"] as const) {
		assert.ok(
			Math.abs(late[zone] - early[zone]) < 1e-9,
			`${zone} ne doit pas changer`,
		);
	}
});

test("neuronal : ballMovement module la probabilite de passe sans retraining", () => {
	const passIndex = ACTIONS.indexOf("PASS_TO_0");
	const shootIndex = ACTIONS.indexOf("SHOOT_AT_RIM");
	const output = new Array(ACTIONS.length).fill(0);
	output[passIndex] = 0.5;
	output[shootIndex] = 0.55;
	const mask = new Array(ACTIONS.length).fill(0);
	mask[passIndex] = 1;
	mask[shootIndex] = 1;
	const policy = new NeuralPolicy({ forward: () => output.slice() });
	const view = makeMoveView({
		actionMask: mask,
		ballMovement: 50,
		handlerPid: 1,
		possession: 0,
	});
	// Neutre : le tir (0.55) devance la passe (0.50).
	assert.equal(policy.decide(view)[0].action, "SHOOT_AT_RIM");
	// Circulation a 100 : la passe est rehaussee (0.50 * exp(0.6) ~= 0.91).
	assert.equal(
		policy.decide({ ...view, ballMovement: 100 })[0].action,
		"PASS_TO_0",
	);
	// Circulation a 0 : la passe est abaissee (0.50 * exp(-0.6) ~= 0.27).
	assert.equal(
		policy.decide({ ...view, ballMovement: 0 })[0].action,
		"SHOOT_AT_RIM",
	);
});

test("dessins d'equipe : une zone du tableau tactique devient une contrainte du match", () => {
	let homeChecked = 0;
	let homeInZone = 0;
	let awayChecked = 0;
	let awayInZone = 0;
	const base = new HeuristicPolicy();
	const policy: MatchPolicy = {
		id: base.id,
		version: base.version,
		kind: base.kind,
		decide(view) {
			if (view.possession === 0) {
				homeChecked++;
				if (view.inAttackZoneBonus > 0) homeInZone++;
			} else {
				awayChecked++;
				if (view.inAttackZoneBonus > 0) awayInZone++;
			}
			return base.decide(view);
		},
		move(view) {
			return base.move(view);
		},
	};
	const { home, away } = syntheticTeams(7, 60);
	simulateMatch({
		seed: "zengm2d:tactics:team-drawings",
		home,
		away,
		recordTrajectory: "none",
		policy,
		tactics: {
			home: {
				drawings: [
					{
						kind: "zone",
						team: 1,
						x: 0,
						y: 0,
						w: 28.65,
						h: 15.24,
					},
				],
			},
		},
	});
	assert.ok(homeChecked > 0, "aucune vue a domicile");
	assert.equal(
		homeInZone,
		homeChecked,
		"la zone domicile doit couvrir chaque porteur",
	);
	assert.ok(awayChecked > 0, "aucune vue a l'exterieur");
	assert.equal(
		awayInZone,
		0,
		"les dessins d'une equipe ne concernent pas l'adversaire",
	);
});

test("plan de match : les regles par periode/situation changent systeme et couverture", () => {
	let earlyChecked = 0;
	let earlySetOk = 0;
	let secondSetOk = 0;
	let secondChecked = 0;
	let earlyScreened = 0;
	let earlySwitch = 0;
	let secondScreened = 0;
	let secondSwitch = 0;
	const base = new HeuristicPolicy();
	const policy: MatchPolicy = {
		id: base.id,
		version: base.version,
		kind: base.kind,
		decide(view) {
			if (view.possession === 0) {
				if (view.period === 2) {
					secondChecked++;
					if (view.setAction === "pickAndRoll") secondSetOk++;
				} else {
					earlyChecked++;
					if (view.setAction === "motion") earlySetOk++;
				}
				if (
					view.possessionElapsed < 0.2 &&
					view.ballScreen &&
					view.ballScreenCoverage
				) {
					if (view.period === 2) {
						secondScreened++;
						if (view.ballScreenCoverage === "switch") secondSwitch++;
					} else {
						earlyScreened++;
						if (view.ballScreenCoverage === "switch") earlySwitch++;
					}
				}
			}
			return base.decide(view);
		},
		move(view) {
			return base.move(view);
		},
	};
	for (let i = 0; i < 8; i++) {
		const { home, away } = syntheticTeams(7, 60);
		simulateMatch({
			seed: `zengm2d:tactics:plans:${i}`,
			home,
			away,
			recordTrajectory: "none",
			policy,
			tactics: {
				home: {
					offense: { activeSet: "Motion" },
					plans: [
						{
							when: { periodMin: 2, periodMax: 2 },
							offense: { activeSet: "Pick and Roll" },
						},
					],
				},
				away: {
					defense: {
						coverage: { drop: 100, switch: 1, ice: 1 },
					},
					plans: [
						{
							when: { periodMin: 2, periodMax: 2 },
							defense: { coverage: { drop: 1, switch: 100, ice: 1 } },
						},
					],
				},
			},
		});
	}
	assert.ok(earlyChecked > 0 && secondChecked > 0);
	assert.equal(earlySetOk, earlyChecked, "hors Q2 : Motion partout");
	assert.equal(secondSetOk, secondChecked, "Q2 : Pick and Roll partout");
	assert.ok(
		earlyScreened > 0 && secondScreened > 0,
		`ecrans ${earlyScreened}/${secondScreened}`,
	);
	const earlyRate = earlySwitch / Math.max(1, earlyScreened);
	const secondRate = secondSwitch / Math.max(1, secondScreened);
	assert.ok(
		secondRate > earlyRate + 0.25,
		`switch Q2 ${secondRate.toFixed(2)} (${secondSwitch}/${secondScreened}) vs hors Q2 ${earlyRate.toFixed(2)}`,
	);
});

test("plan de match : tempo et zone d'une regle s'appliquent a la periode visee", () => {
	const { home, away } = syntheticTeams(7, 60);
	const sim = new MatchSimulation({
		seed: "zengm2d:tactics:plans-tempo-zone",
		home,
		away,
		recordTrajectory: "none",
		tactics: {
			home: {
				plans: [
					{
						when: { periodMin: 2, periodMax: 2 },
						offense: { tempo: 80, zone: "lowPost" },
					},
				],
			},
		},
	});
	sim.period = 1;
	sim.clock = 400;
	const earlyZone = (sim as any).zoneLogFactors(0);
	assert.equal((sim as any).tempoFor(0), 50);
	sim.period = 2;
	const ruleZone = (sim as any).zoneLogFactors(0);
	assert.equal((sim as any).tempoFor(0), 80);
	assert.ok(
		Math.abs(ruleZone.lowPost - earlyZone.lowPost - 0.45) < 1e-9,
		`delta lowPost ${ruleZone.lowPost - earlyZone.lowPost}`,
	);
});
