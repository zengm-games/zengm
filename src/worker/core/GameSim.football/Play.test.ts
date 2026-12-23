import { assert, beforeAll, describe, test } from "vitest";
import Play from "./Play.ts";
import { genTwoTeams, initGameSim } from "./index.test.ts";
import { g } from "../../util/index.ts";

beforeAll(async () => {
	await genTwoTeams();
});

describe("penalty situations", () => {
	test("offensive penalties on pass -> confirm penalty yardage applied against line of scrimmage", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 1;
		game.toGo = 10;
		game.scrimmage = 19;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("pass");
		const p = game.pickPlayer(game.o);

		const play = game.currentPlay;

		assert.strictEqual(play.state.current.scrimmage, 19, "before snap");

		play.addEvent({
			type: "dropback",
			pbw: new Map(),
		});
		play.addEvent({
			type: "penalty",
			p,
			automaticFirstDown: false,
			name: "Pass interference",
			penYds: 10,
			spotYds: undefined,
			t: game.o,
			tackOn: false,
		});
		play.addEvent({
			type: "pss",
			qb: p,
			target: p,
		});
		play.addEvent({
			type: "pssCmp",
			qb: p,
			target: p,
			yds: 21,
		});

		assert.strictEqual(
			play.state.current.scrimmage,
			40,
			"before penalty application",
		);

		play.adjudicatePenalties(false);

		// This is 10, not 9, because it's doing half the distance to the goal
		assert.strictEqual(
			play.state.current.scrimmage,
			10,
			"after penalty application",
		);
	});

	test("penalty on kick return -> kick being over should be reflected in state", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.awaitingKickoff = 0;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("kickoff");
		const po = game.pickPlayer(game.o);
		const pd = game.pickPlayer(game.d);

		const play = game.currentPlay;

		play.addEvent({
			type: "k",
			p: po,
			kickTo: 40,
		});
		play.addEvent({
			type: "possessionChange",
			yds: 0,
			subtype: "kickoff",
		});

		assert.strictEqual(play.state.current.scrimmage, 40, "before return");

		play.addEvent({
			type: "penalty",
			p: po,
			automaticFirstDown: true,
			name: "Horse collar tackle",
			penYds: 15,
			spotYds: 4,
			t: play.state.current.d,
			tackOn: false,
		});
		play.addEvent({
			type: "kr",
			p: pd,
			yds: 10,
		});

		assert.strictEqual(
			play.state.current.scrimmage,
			50,
			"before penalty application",
		);

		play.commit(false);

		assert.strictEqual(
			play.state.current.scrimmage,
			59,
			"after penalty application",
		);

		assert.strictEqual(
			game.awaitingKickoff,
			undefined,
			"awaitingKickoff is persisted",
		);
	});

	test("1st and 10 after penalty on kick return", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.awaitingKickoff = 0;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("kickoff");
		const po = game.pickPlayer(game.o);
		const pd = game.pickPlayer(game.d);

		const play = game.currentPlay;

		play.addEvent({
			type: "k",
			p: po,
			kickTo: 40,
		});
		play.addEvent({
			type: "possessionChange",
			yds: 0,
			subtype: "kickoff",
		});

		assert.strictEqual(play.state.current.scrimmage, 40, "before return");

		play.addEvent({
			type: "penalty",
			p: pd,
			automaticFirstDown: false,
			name: "Holding",
			penYds: 10,
			spotYds: 8,
			t: game.d,
			tackOn: false,
		});
		play.addEvent({
			type: "kr",
			p: pd,
			yds: 10,
		});

		assert.strictEqual(
			play.state.current.scrimmage,
			50,
			"before penalty application",
		);

		play.commit(false);

		assert.strictEqual(
			play.state.current.scrimmage,
			38,
			"after penalty application",
		);

		assert.strictEqual(game.down, 1, "down");

		assert.strictEqual(game.toGo, 10, "toGo");
	});

	for (const [toGo, finalPts, better, doesNot] of [
		[10, 3, "better", "does not"],
		[1, 0, "worse", "does"],
	] as any) {
		test(`made FG is ${better} than a 5 yard penalty that ${doesNot} give a 1st down`, async () => {
			const game = await initGameSim();
			game.o = 0;
			game.d = 1;
			game.down = 4;
			game.toGo = toGo;
			game.scrimmage = 80;
			game.currentPlay = new Play(game);

			game.updatePlayersOnField("fieldGoal");
			const distance = 100 - game.scrimmage + 17;
			const p = game.pickPlayer(game.o);

			const play = game.currentPlay;

			assert.deepStrictEqual(play.state.current.pts, [0, 0], "before snap");

			play.addEvent({
				type: "penalty",
				p,
				automaticFirstDown: false,
				name: "Too many men on the field",
				penYds: 5,
				spotYds: undefined,
				t: game.d,
				tackOn: false,
			});

			play.addEvent({
				type: "fg",
				p,
				made: true,
				distance,
				late: false,
			});

			assert.deepStrictEqual(
				play.state.current.pts,
				[3, 0],
				"before penalty application",
			);

			play.adjudicatePenalties(false);

			assert.deepStrictEqual(
				play.state.current.pts,
				[finalPts, 0],
				"after penalty application",
			);
		});
	}

	test("made late FG is better than a 5 yard penalty that does give a 1st down", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 4;
		game.toGo = 1;
		game.scrimmage = 80;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("fieldGoal");
		const distance = 100 - game.scrimmage + 17;
		const p = game.pickPlayer(game.o);

		const play = game.currentPlay;

		assert.deepStrictEqual(play.state.current.pts, [0, 0], "before snap");

		play.addEvent({
			type: "penalty",
			p,
			automaticFirstDown: false,
			name: "Too many men on the field",
			penYds: 5,
			spotYds: undefined,
			t: game.d,
			tackOn: false,
		});

		play.addEvent({
			type: "fg",
			p,
			made: true,
			distance,
			late: true,
		});

		assert.deepStrictEqual(
			play.state.current.pts,
			[3, 0],
			"before penalty application",
		);

		play.adjudicatePenalties(false);

		assert.deepStrictEqual(
			play.state.current.pts,
			[3, 0],
			"after penalty application",
		);
	});

	test("accept penalty to prevent TD", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 1;
		game.toGo = 10;
		game.scrimmage = 29;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("pass");
		const p = game.pickPlayer(game.o);
		const qb = game.getTopPlayerOnField(game.o, "QB");
		const target = game.getTopPlayerOnField(game.o, "WR");

		const play = game.currentPlay;

		assert.deepStrictEqual(play.state.current.pts, [0, 0], "before snap");

		play.addEvent({
			type: "dropback",
			pbw: new Map(),
		});
		play.addEvent({
			type: "penalty",
			p,
			automaticFirstDown: false,
			name: "Holding",
			penYds: 10,
			spotYds: 0,
			t: game.o,
			tackOn: false,
		});
		play.addEvent({
			type: "pss",
			qb,
			target,
		});

		const { td } = play.addEvent({
			type: "pssCmp",
			qb,
			target,
			yds: 100 - game.scrimmage,
		});

		assert.deepStrictEqual(td, true);

		play.addEvent({
			type: "pssTD",
			qb,
			target,
		});

		assert.deepStrictEqual(
			play.state.current.pts,
			[6, 0],
			"before penalty application",
		);

		play.adjudicatePenalties(false);

		assert.deepStrictEqual(
			play.state.current.pts,
			[0, 0],
			"after penalty application",
		);
	});

	test("automatic first down penalty -> 1st and 10", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 2;
		game.toGo = 16;
		game.scrimmage = 24;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("pass");
		const p = game.pickPlayer(game.o);

		const play = game.currentPlay;

		play.addEvent({
			type: "dropback",
			pbw: new Map(),
		});
		play.addEvent({
			type: "penalty",
			p,
			automaticFirstDown: true,
			name: "Unnecessary roughness",
			penYds: 15,
			spotYds: 0,
			t: game.d,
			tackOn: true,
		});
		play.addEvent({
			type: "pss",
			qb: p,
			target: p,
		});
		play.addEvent({
			type: "pssInc",
			defender: undefined,
		});

		play.commit(false);

		assert.strictEqual(play.state.current.down, 1);
		assert.strictEqual(play.state.current.toGo, 10);
		assert.strictEqual(play.state.current.scrimmage, 39);
	});

	const defensivePenaltyAsTimeExpires = async ({
		halftime = false,
		ptsOffense,
		ptsDefense,
		scrimmage = 40,
		ydsGained,
	}: {
		halftime?: boolean;
		ptsOffense: number;
		ptsDefense: number;
		scrimmage?: number;
		ydsGained: number | undefined;
	}) => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 3;
		game.toGo = 20;
		game.scrimmage = scrimmage;
		game.team[0].stat.pts = ptsOffense;
		game.team[0].stat.ptsQtrs = halftime
			? [0, ptsOffense]
			: [0, 0, 0, ptsOffense];
		game.team[1].stat.pts = ptsDefense;
		game.team[1].stat.ptsQtrs = halftime
			? [0, ptsDefense]
			: [0, 0, 0, ptsDefense];
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("pass");
		const qb = game.getTopPlayerOnField(game.o, "QB");
		const target = game.getTopPlayerOnField(game.o, "WR");
		const defender = game.pickPlayer(game.d);

		const play = game.currentPlay;

		play.addEvent({
			type: "dropback",
			pbw: new Map(),
		});
		play.addEvent({
			type: "penalty",
			p: defender,
			automaticFirstDown: false,
			name: "Offside",
			penYds: 5,
			spotYds: undefined,
			t: game.d,
			tackOn: false,
		});
		play.addEvent({
			type: "pss",
			qb,
			target,
		});
		if (ydsGained === undefined) {
			play.addEvent({
				type: "pssInc",
				defender: undefined,
			});
		} else {
			play.addEvent({
				type: "pssCmp",
				qb,
				target,
				yds: ydsGained,
			});
		}

		play.commit(true);

		return game;
	};

	test("defensive penalty as time expires at end of game, offense losing -> accept to get an untimed down", async () => {
		// Declining would be a first down, which is better if the game wasn't over
		const game = await defensivePenaltyAsTimeExpires({
			ptsOffense: 0,
			ptsDefense: 3,
			ydsGained: 25,
		});

		assert.strictEqual(game.playUntimedPossession, true);
		assert.strictEqual(game.scrimmage, 45);
	});

	test("defensive penalty as time expires at end of game, offense winning -> decline to end the game", async () => {
		// Accepting would be better field position, if the game wasn't over
		const game = await defensivePenaltyAsTimeExpires({
			ptsOffense: 3,
			ptsDefense: 0,
			ydsGained: undefined,
		});

		assert.strictEqual(game.playUntimedPossession, false);
		assert.strictEqual(game.scrimmage, 40);
	});

	test("defensive penalty as time expires at end of half, in scoring range -> accept to get an untimed down", async () => {
		const game = await defensivePenaltyAsTimeExpires({
			halftime: true,
			ptsOffense: 0,
			ptsDefense: 0,
			scrimmage: 60,
			ydsGained: undefined,
		});

		assert.strictEqual(game.playUntimedPossession, true);
		assert.strictEqual(game.scrimmage, 65);
	});

	test("defensive penalty as time expires at end of half, not in scoring range -> decline", async () => {
		const game = await defensivePenaltyAsTimeExpires({
			halftime: true,
			ptsOffense: 0,
			ptsDefense: 0,
			scrimmage: 20,
			ydsGained: undefined,
		});

		assert.strictEqual(game.playUntimedPossession, false);
		assert.strictEqual(game.scrimmage, 20);
	});

	test("offsetting penalties as time expires at end of half -> untimed down", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 2;
		game.toGo = 10;
		game.scrimmage = 40;
		game.team[0].stat.ptsQtrs = [0, 0];
		game.team[1].stat.ptsQtrs = [0, 0];
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("pass");
		const qb = game.getTopPlayerOnField(game.o, "QB");
		const target = game.getTopPlayerOnField(game.o, "WR");
		const defender = game.pickPlayer(game.d);

		const play = game.currentPlay;

		play.addEvent({
			type: "dropback",
			pbw: new Map(),
		});
		play.addEvent({
			type: "penalty",
			p: qb,
			automaticFirstDown: false,
			name: "Holding",
			penYds: 10,
			spotYds: 0,
			t: game.o,
			tackOn: false,
		});
		play.addEvent({
			type: "penalty",
			p: defender,
			automaticFirstDown: false,
			name: "Offside",
			penYds: 5,
			spotYds: undefined,
			t: game.d,
			tackOn: false,
		});
		play.addEvent({
			type: "pss",
			qb,
			target,
		});
		play.addEvent({
			type: "pssCmp",
			qb,
			target,
			yds: 20,
		});

		play.commit(true);

		assert.strictEqual(game.playUntimedPossession, true);
		assert.strictEqual(game.down, 2);
		assert.strictEqual(game.scrimmage, 40);
	});

	test("offsetting penalties after 2 turnovers as time expires at end of half -> no untimed down", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 2;
		game.toGo = 10;
		game.scrimmage = 40;
		game.team[0].stat.ptsQtrs = [0, 0];
		game.team[1].stat.ptsQtrs = [0, 0];
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("pass");
		const qb = game.getTopPlayerOnField(game.o, "QB");
		const target = game.getTopPlayerOnField(game.o, "WR");
		const defender = game.pickPlayer(game.d);

		const play = game.currentPlay;

		play.addEvent({
			type: "dropback",
			pbw: new Map(),
		});
		play.addEvent({
			type: "pss",
			qb,
			target,
		});
		play.addEvent({
			type: "possessionChange",
			subtype: "turnover",
			yds: 10,
		});
		play.addEvent({
			type: "int",
			qb,
			defender,
			ydsReturn: 5,
		});
		play.addEvent({
			type: "fmb",
			pFumbled: defender,
			pForced: target,
			yds: 0,
		});
		play.addEvent({
			type: "possessionChange",
			subtype: "turnover",
			yds: 0,
		});
		play.addEvent({
			type: "fmbRec",
			pFumbled: defender,
			pRecovered: target,
			lost: true,
			yds: 3,
		});
		play.addEvent({
			type: "penalty",
			p: target,
			automaticFirstDown: false,
			name: "Holding",
			penYds: 10,
			spotYds: 0,
			t: 0,
			tackOn: false,
		});
		play.addEvent({
			type: "penalty",
			p: defender,
			automaticFirstDown: false,
			name: "Holding",
			penYds: 10,
			spotYds: 0,
			t: 1,
			tackOn: false,
		});

		play.commit(true);

		// Back with the original offense, but after possession changes, so the down is not replayed
		assert.strictEqual(game.o, 0);
		assert.strictEqual(game.down, 1);
		assert.strictEqual(game.playUntimedPossession, false);
	});

	test("penalty on offense on made xp -> accept", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 1;
		game.toGo = 10;
		game.scrimmage = 90;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("fieldGoal");
		const p = game.pickPlayer(game.o);

		const play = game.currentPlay;

		play.addEvent({
			type: "penalty",
			p,
			automaticFirstDown: false,
			name: "Unnecessary roughness",
			penYds: 15,
			spotYds: 0,
			t: game.o,
			tackOn: true,
		});
		play.addEvent({
			type: "xp",
			p,
			distance: 33,
			made: true,
		});

		assert.deepStrictEqual(play.state.current.pts, [1, 0]);

		play.adjudicatePenalties(false);

		assert.deepStrictEqual(play.state.current.pts, [0, 0]);
	});

	test("penalty on offense on missed xp -> decline", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 1;
		game.toGo = 10;
		game.scrimmage = 90;
		game.awaitingKickoff = undefined;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("fieldGoal");
		const p = game.pickPlayer(game.o);

		const play = game.currentPlay;

		play.addEvent({
			type: "penalty",
			p,
			automaticFirstDown: false,
			name: "Unnecessary roughness",
			penYds: 15,
			spotYds: 0,
			t: game.o,
			tackOn: true,
		});
		play.addEvent({
			type: "xp",
			p,
			distance: 33,
			made: false,
		});

		assert.deepStrictEqual(
			play.state.current.awaitingKickoff,
			0,
			"before declining penalty",
		);

		play.adjudicatePenalties(false);

		assert.deepStrictEqual(
			play.state.current.awaitingKickoff,
			0,
			"after declining penalty",
		);
	});

	test("offensive penalty on pass -> down does not increase", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 2;
		game.toGo = 2;
		game.scrimmage = 28;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("pass");
		const p = game.pickPlayer(game.o);

		const play = game.currentPlay;

		play.addEvent({
			type: "dropback",
			pbw: new Map(),
		});
		play.addEvent({
			type: "penalty",
			p,
			automaticFirstDown: false,
			name: "Holding",
			penYds: 10,
			spotYds: 4,
			t: game.o,
			tackOn: false,
		});
		play.addEvent({
			type: "pss",
			qb: p,
			target: p,
		});
		play.addEvent({
			type: "pssCmp",
			qb: p,
			target: p,
			yds: 6,
		});

		assert.strictEqual(
			play.state.current.down,
			3,
			"before penalty application",
		);

		play.commit(false);

		assert.strictEqual(play.state.current.down, 2, "after penalty application");
	});

	test("defense usually prefers 4th down over 3rd down", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 3;
		game.toGo = 10;
		game.scrimmage = 40;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("pass");
		const p = game.pickPlayer(game.o);

		const play = game.currentPlay;

		play.addEvent({
			type: "dropback",
			pbw: new Map(),
		});
		play.addEvent({
			type: "penalty",
			p,
			automaticFirstDown: false,
			name: "Holding",
			penYds: 10,
			spotYds: undefined,
			tackOn: false,
			t: game.o,
		});
		play.addEvent({
			type: "pss",
			qb: p,
			target: p,
		});
		play.addEvent({
			type: "pssInc",
			defender: p,
		});

		assert.strictEqual(
			play.state.current.down,
			4,
			"before penalty application",
		);

		play.commit(false);

		assert.strictEqual(play.state.current.down, 4, "after penalty application");
	});

	test("roughing the passer adds to end of completed pass and stats from pass persist", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 1;
		game.toGo = 10;
		game.scrimmage = 20;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("pass");
		const po = game.pickPlayer(game.o);
		const pd = game.pickPlayer(game.d);

		const play = game.currentPlay;

		assert.strictEqual(play.state.current.scrimmage, 20);

		play.addEvent({
			type: "dropback",
			pbw: new Map(),
		});
		play.addEvent({
			type: "penalty",
			p: pd,
			automaticFirstDown: true,
			name: "Roughing the passer",
			penYds: 15,
			spotYds: 10,
			t: game.d,
			tackOn: true,
		});
		play.addEvent({
			type: "pss",
			qb: po,
			target: po,
		});
		play.addEvent({
			type: "pssCmp",
			qb: po,
			target: po,
			yds: 10,
		});

		assert.strictEqual(play.state.current.scrimmage, 30);

		assert.strictEqual(po.stat.pssYds, 10);

		play.adjudicatePenalties(false);

		assert.strictEqual(play.state.current.scrimmage, 45);

		assert.strictEqual(po.stat.pssYds, 10);
	});

	test("penalty during extra point", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 5; // Meaning it was a 4th down when the TD was scored
		game.toGo = 10;
		game.scrimmage = 103;
		game.awaitingAfterTouchdown = true;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("pass");
		const p = game.pickPlayer(game.o);

		const play = game.currentPlay;

		play.addEvent({
			type: "penalty",
			p,
			automaticFirstDown: false,
			name: "False start",
			penYds: 5,
			spotYds: undefined,
			tackOn: false,
			t: game.o,
		});

		play.commit(false);

		assert.strictEqual(game.awaitingAfterTouchdown, true);

		assert.strictEqual(game.o, 0);
	});

	test("penalty on punt resulting in first down for punting team should not reset currentDrive", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 1;
		game.toGo = 10;
		game.scrimmage = 20;
		game.currentDrive = game.o;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("punt");
		const pd = game.pickPlayer(game.d);

		const play = game.currentPlay;

		assert.strictEqual(play.state.initial.currentDrive, 0);
		assert.strictEqual(play.state.current.currentDrive, 0);

		play.addEvent({
			type: "possessionChange",
			subtype: "punt",
			yds: 0,
		});

		assert.strictEqual(play.state.current.currentDrive, undefined);

		play.addEvent({
			type: "penalty",
			p: pd,
			automaticFirstDown: true,
			name: "Unnecessary roughness",
			penYds: 15,
			spotYds: 10,
			t: game.d,
			tackOn: true,
		});

		assert.strictEqual(play.state.current.currentDrive, undefined);

		play.adjudicatePenalties(false);

		assert.strictEqual(play.state.current.currentDrive, 0);
	});

	test("taunting on punt return is enforced from end of return and does not give punting team a first down", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 4;
		game.toGo = 2;
		game.scrimmage = 55;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("punt");
		const punter = game.pickPlayer(0);
		const returner = game.pickPlayer(1);

		const play = game.currentPlay;

		// 42-yard punt from opp 45 to opp 3, then 6-yard return to own 9
		play.addEvent({
			type: "p",
			p: punter,
			yds: 42,
		});
		play.addEvent({
			type: "possessionChange",
			subtype: "punt",
			yds: 0,
		});
		play.addEvent({
			type: "penalty",
			p: returner,
			automaticFirstDown: false,
			name: "Taunting",
			penYds: 15,
			spotYds: 6,
			t: 1,
			tackOn: true,
		});
		play.addEvent({
			type: "pr",
			p: returner,
			yds: 6,
		});

		play.commit(false);

		// Receiving team keeps possession, 1st & 10, half the distance to the goal from the 9-yard line
		assert.strictEqual(play.state.current.o, 1);
		assert.strictEqual(play.state.current.down, 1);
		assert.strictEqual(play.state.current.toGo, 10);
		assert.strictEqual(play.state.current.scrimmage, 5);
	});

	test("taunting on punt return in open field enforces 15 yards from end of return", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 4;
		game.toGo = 2;
		game.scrimmage = 35;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("punt");
		const punter = game.pickPlayer(0);
		const returner = game.pickPlayer(1);

		const play = game.currentPlay;

		// 40-yard punt from own 35 to opp 25, then 15-yard return to own 40
		play.addEvent({
			type: "p",
			p: punter,
			yds: 40,
		});
		play.addEvent({
			type: "possessionChange",
			subtype: "punt",
			yds: 0,
		});
		play.addEvent({
			type: "penalty",
			p: returner,
			automaticFirstDown: false,
			name: "Taunting",
			penYds: 15,
			spotYds: 15,
			t: 1,
			tackOn: true,
		});
		play.addEvent({
			type: "pr",
			p: returner,
			yds: 15,
		});

		play.commit(false);

		// Return counts (own 40), then 15 yards back to own 25, receiving team 1st & 10
		assert.strictEqual(play.state.current.o, 1);
		assert.strictEqual(play.state.current.down, 1);
		assert.strictEqual(play.state.current.toGo, 10);
		assert.strictEqual(play.state.current.scrimmage, 25);
	});

	test("taunting plus illegal block on punt return keeps receiving team possession", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 4;
		game.toGo = 2;
		game.scrimmage = 30;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("punt");
		const punter = game.pickPlayer(0);
		const returner = game.pickPlayer(1);

		const play = game.currentPlay;

		// 40-yard punt from own 30 to opp 30, 6-yard return to own 36
		play.addEvent({
			type: "p",
			p: punter,
			yds: 40,
		});
		play.addEvent({
			type: "possessionChange",
			subtype: "punt",
			yds: 0,
		});
		play.addEvent({
			type: "penalty",
			p: returner,
			automaticFirstDown: false,
			name: "Illegal block above the waist",
			penYds: 10,
			spotYds: 3,
			t: 1,
			tackOn: false,
		});
		play.addEvent({
			type: "penalty",
			p: returner,
			automaticFirstDown: false,
			name: "Taunting",
			penYds: 15,
			spotYds: 6,
			t: 1,
			tackOn: true,
		});
		play.addEvent({
			type: "pr",
			p: returner,
			yds: 6,
		});

		play.commit(false);

		// Kicking team declines 10-yd block (would be own 23) and accepts 15-yd taunting (own 21);
		// receiving team keeps possession with 1st & 10
		assert.strictEqual(play.state.current.o, 1);
		assert.strictEqual(play.state.current.down, 1);
		assert.strictEqual(play.state.current.toGo, 10);
		assert.strictEqual(play.state.current.scrimmage, 21);
	});

	test("taunting on kickoff return enforces 15 yards from end of return and keeps receiving team possession", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.awaitingKickoff = 0;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("kickoff");
		const kicker = game.pickPlayer(0);
		const returner = game.pickPlayer(1);

		const play = game.currentPlay;

		play.addEvent({
			type: "k",
			p: kicker,
			kickTo: 10,
		});
		play.addEvent({
			type: "possessionChange",
			subtype: "kickoff",
			yds: 0,
		});
		play.addEvent({
			type: "penalty",
			p: returner,
			automaticFirstDown: false,
			name: "Taunting",
			penYds: 15,
			spotYds: 25,
			t: 1,
			tackOn: true,
		});
		play.addEvent({
			type: "kr",
			p: returner,
			yds: 25,
		});

		play.commit(false);

		// Returned from 10 to 35, then 15 yards back to 20, receiving team 1st & 10
		assert.strictEqual(play.state.current.o, 1);
		assert.strictEqual(play.state.current.down, 1);
		assert.strictEqual(play.state.current.toGo, 10);
		assert.strictEqual(play.state.current.scrimmage, 20);
	});
});

describe("overtime", () => {
	const initOvertime = async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.team[0].stat.ptsQtrs = [0, 0, 0, 0, 0];
		game.team[1].stat.ptsQtrs = [0, 0, 0, 0, 0];

		return game;
	};

	test("touchdown on first possession", async () => {
		const types = [
			["suddenDeath", "over"],
			["exceptFg", "over"],
			["bothPossess", "firstPossession"],
		] as const;
		for (const [footballOvertime, overtimeState] of types) {
			g.setWithoutSavingToDB("footballOvertime", footballOvertime);

			const game = await initOvertime();
			game.overtimeState = "firstPossession";
			game.currentPlay = new Play(game);

			game.updatePlayersOnField("run");
			const p = game.pickPlayer(game.o);

			const play = game.currentPlay;

			play.addEvent({
				type: "rusTD",
				p,
			});

			play.commit(false);

			assert.deepEqual(game.overtimeState, overtimeState);
		}
	});

	test("FG on first possession", async () => {
		const types = [
			["suddenDeath", "over"],
			["exceptFg", "firstPossession"],
			["bothPossess", "firstPossession"],
		] as const;
		for (const [footballOvertime, overtimeState] of types) {
			g.setWithoutSavingToDB("footballOvertime", footballOvertime);

			const game = await initOvertime();
			game.overtimeState = "firstPossession";
			game.currentPlay = new Play(game);

			game.updatePlayersOnField("fieldGoal");
			const p = game.pickPlayer(game.o);

			const play = game.currentPlay;

			play.addEvent({
				type: "fg",
				p,
				distance: 30,
				made: true,
				late: false,
			});

			play.commit(false);

			assert.deepEqual(game.overtimeState, overtimeState);
		}
	});

	test("FG on second possession", async () => {
		const types = [
			["exceptFg", "over"],
			["bothPossess", "over"],
		] as const;
		for (const [footballOvertime, overtimeState] of types) {
			g.setWithoutSavingToDB("footballOvertime", footballOvertime);

			const game = await initOvertime();
			game.overtimeState = "secondPossession";
			game.currentPlay = new Play(game);

			game.updatePlayersOnField("fieldGoal");
			const p = game.pickPlayer(game.o);

			const play = game.currentPlay;

			play.addEvent({
				type: "fg",
				p,
				distance: 30,
				made: true,
				late: false,
			});

			play.commit(false);

			assert.deepEqual(game.overtimeState, overtimeState);
		}
	});

	test("safety on first possession -> over", async () => {
		const types = [
			["suddenDeath", "over"],
			["exceptFg", "over"],
			["bothPossess", "over"],
		] as const;
		for (const [footballOvertime, overtimeState] of types) {
			g.setWithoutSavingToDB("footballOvertime", footballOvertime);

			const game = await initOvertime();
			game.overtimeState = "firstPossession";
			game.currentPlay = new Play(game);

			game.updatePlayersOnField("run");
			const p = game.pickPlayer(game.d);

			const play = game.currentPlay;

			play.addEvent({
				type: "defSft",
				p,
			});

			play.commit(false);

			assert.deepEqual(game.overtimeState, overtimeState);
		}
	});

	test("touchdown on first possession negated by penalty -> not over", async () => {
		g.setWithoutSavingToDB("footballOvertime", "suddenDeath");

		const game = await initOvertime();
		game.overtimeState = "firstPossession";
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("run");
		const p = game.pickPlayer(game.o);

		const play = game.currentPlay;

		play.addEvent({
			type: "penalty",
			p,
			automaticFirstDown: false,
			name: "Holding",
			penYds: 10,
			spotYds: 0,
			t: game.o,
			tackOn: false,
		});

		play.addEvent({
			type: "rusTD",
			p,
		});

		play.commit(false);

		assert.deepEqual(game.overtimeState, "firstPossession");
	});

	test("missed XP and losing -> over", async () => {
		const scenarios = [
			{
				made: true,
				overtimeState: "bothTeamsPossessed",
			},
			{
				made: false,
				overtimeState: "over",
			},
		];

		for (const { made, overtimeState } of scenarios) {
			g.setWithoutSavingToDB("footballOvertime", "bothPossess");

			const game = await initOvertime();
			game.team[0].stat.pts = 6;
			game.team[1].stat.pts = 7;
			game.overtimeState = "bothTeamsPossessed";
			game.currentPlay = new Play(game);

			game.updatePlayersOnField("run");
			const p = game.pickPlayer(game.o);

			const play = game.currentPlay;

			play.addEvent({
				type: "xp",
				p,
				distance: 35,
				made,
			});

			play.commit(false);

			assert.deepEqual(
				game.overtimeState,
				overtimeState,
				`${made ? "made" : "missed"} XP`,
			);
		}
	});
});

describe("one penalty on each team", () => {
	test("15 yard penalty overrules 5 yard penalty", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 2;
		game.toGo = 7;
		game.scrimmage = 35;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("pass");
		const p = game.pickPlayer(game.o);

		const play = game.currentPlay;

		play.addEvent({
			type: "dropback",
			pbw: new Map(),
		});
		play.addEvent({
			type: "penalty",
			p,
			automaticFirstDown: false,
			name: "Taunting",
			penYds: 15,
			spotYds: 4,
			t: game.o,
			tackOn: true,
		});
		play.addEvent({
			type: "penalty",
			p,
			automaticFirstDown: true,
			name: "Holding",
			penYds: 5,
			spotYds: undefined,
			t: game.d,
			tackOn: false,
		});
		play.addEvent({
			type: "pss",
			qb: p,
			target: p,
		});
		play.addEvent({
			type: "pssCmp",
			qb: p,
			target: p,
			yds: 4,
		});

		assert.strictEqual(
			play.state.current.scrimmage,
			39,
			"before penalty application",
		);

		play.commit(false);

		// Not sure this makes sense. Should the tack-on foul always be tack-on? If so, should it be 2nd and 18 maybe? Or 3rd and 18? I dunno
		assert.strictEqual(play.state.current.down, 2);
		assert.strictEqual(play.state.current.toGo, 22);
		assert.strictEqual(play.state.current.scrimmage, 20);
	});

	test("two penalties after change of possession -> roll back to change of possession", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.awaitingKickoff = 0;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("kickoff");
		const po = game.pickPlayer(game.o);
		const pd = game.pickPlayer(game.d);

		const play = game.currentPlay;

		play.addEvent({
			type: "k",
			p: po,
			kickTo: 40,
		});
		play.addEvent({
			type: "possessionChange",
			yds: 0,
			subtype: "kickoff",
		});

		assert.strictEqual(play.state.current.scrimmage, 40, "before return");

		play.addEvent({
			type: "penalty",
			p: po,
			automaticFirstDown: false,
			name: "Holding",
			penYds: 10,
			spotYds: -3,
			t: game.o,
			tackOn: false,
		});
		play.addEvent({
			type: "penalty",
			p: pd,
			automaticFirstDown: true,
			name: "Holding",
			penYds: 5,
			spotYds: undefined,
			t: game.d,
			tackOn: false,
		});
		play.addEvent({
			type: "kr",
			p: pd,
			yds: 10,
		});

		assert.strictEqual(
			play.state.current.scrimmage,
			50,
			"before penalty application",
		);

		play.commit(false);

		assert.strictEqual(
			play.state.current.scrimmage,
			40,
			"after penalty application",
		);

		assert.strictEqual(
			game.awaitingKickoff,
			undefined,
			"awaitingKickoff is persisted",
		);
	});

	test("penalty on offense, change of possession, penalty on new offense -> apply only 2nd penalty", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.awaitingKickoff = 0;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("kickoff");
		const po = game.pickPlayer(game.o);
		const pd = game.pickPlayer(game.d);

		const play = game.currentPlay;

		play.addEvent({
			type: "penalty",
			p: po,
			automaticFirstDown: false,
			name: "Holding",
			penYds: 10,
			spotYds: -3,
			t: game.o,
			tackOn: false,
		});

		play.addEvent({
			type: "k",
			p: po,
			kickTo: 40,
		});
		play.addEvent({
			type: "possessionChange",
			yds: 0,
			subtype: "kickoff",
		});

		assert.strictEqual(play.state.current.scrimmage, 40, "before return");

		play.addEvent({
			type: "penalty",
			p: pd,
			automaticFirstDown: true,
			name: "Holding",
			penYds: 5,
			spotYds: 0,
			t: game.d,
			tackOn: false,
		});
		play.addEvent({
			type: "kr",
			p: pd,
			yds: 10,
		});

		assert.strictEqual(
			play.state.current.scrimmage,
			50,
			"before penalty application",
		);

		play.commit(false);

		assert.strictEqual(
			play.state.current.scrimmage,
			35,
			"after penalty application",
		);

		assert.strictEqual(
			game.awaitingKickoff,
			undefined,
			"awaitingKickoff is persisted",
		);

		assert.strictEqual(game.o, 1, "possession change happened");
	});

	test("no special case -> offsetting penalties, replay down", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 2;
		game.toGo = 7;
		game.scrimmage = 80;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("pass");
		const p = game.pickPlayer(game.o);

		const play = game.currentPlay;

		assert.deepStrictEqual(play.state.current.pts, [0, 0]);

		play.addEvent({
			type: "dropback",
			pbw: new Map(),
		});
		play.addEvent({
			type: "penalty",
			p,
			automaticFirstDown: false,
			name: "Holding",
			penYds: 10,
			spotYds: -3,
			t: game.o,
			tackOn: false,
		});
		play.addEvent({
			type: "penalty",
			p,
			automaticFirstDown: true,
			name: "Holding",
			penYds: 5,
			spotYds: undefined,
			t: game.d,
			tackOn: false,
		});
		play.addEvent({
			type: "rus",
			p,
			yds: 20,
		});
		play.addEvent({
			type: "rusTD",
			p,
		});

		assert.strictEqual(play.state.current.scrimmage, 100);

		assert.deepStrictEqual(play.state.current.pts, [6, 0]);

		play.commit(false);

		assert.strictEqual(play.state.current.down, 2);
		assert.strictEqual(play.state.current.toGo, 7);
		assert.strictEqual(play.state.current.scrimmage, 80);
		assert.deepStrictEqual(play.state.current.pts, [0, 0]);
	});

	test("offsetting penalties -> roll back play", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 2;
		game.toGo = 7;
		game.scrimmage = 25;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("pass");
		const p = game.pickPlayer(game.o);

		const play = game.currentPlay;

		play.addEvent({
			type: "dropback",
			pbw: new Map(),
		});
		play.addEvent({
			type: "penalty",
			p,
			automaticFirstDown: false,
			name: "Holding",
			penYds: 10,
			spotYds: -3,
			t: game.o,
			tackOn: false,
		});
		play.addEvent({
			type: "penalty",
			p,
			automaticFirstDown: true,
			name: "Holding",
			penYds: 5,
			spotYds: undefined,
			t: game.d,
			tackOn: false,
		});
		play.addEvent({
			type: "pss",
			qb: p,
			target: p,
		});
		play.addEvent({
			type: "pssCmp",
			qb: p,
			target: p,
			yds: 21,
		});

		assert.strictEqual(
			play.state.current.scrimmage,
			46,
			"before penalty application",
		);

		play.commit(false);

		assert.strictEqual(play.state.current.down, 2);
		assert.strictEqual(play.state.current.toGo, 7);
		assert.strictEqual(play.state.current.scrimmage, 25);
	});

	test("offsetting penalties -> take score off the board", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 2;
		game.toGo = 7;
		game.scrimmage = 80;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("pass");
		const p = game.pickPlayer(game.o);

		const play = game.currentPlay;

		play.addEvent({
			type: "dropback",
			pbw: new Map(),
		});
		play.addEvent({
			type: "penalty",
			p,
			automaticFirstDown: false,
			name: "Holding",
			penYds: 10,
			spotYds: -3,
			t: game.o,
			tackOn: false,
		});
		play.addEvent({
			type: "penalty",
			p,
			automaticFirstDown: true,
			name: "Holding",
			penYds: 5,
			spotYds: undefined,
			t: game.d,
			tackOn: false,
		});
		play.addEvent({
			type: "pss",
			qb: p,
			target: p,
		});
		const { td } = play.addEvent({
			type: "pssCmp",
			qb: p,
			target: p,
			yds: 100 - game.scrimmage,
		});

		assert.deepStrictEqual(td, true);

		play.addEvent({
			type: "pssTD",
			qb: p,
			target: p,
		});

		assert.deepStrictEqual(
			play.state.current.pts,
			[6, 0],
			"play state, before penalty application",
		);

		assert.deepStrictEqual(
			[game.team[0].stat.pts, game.team[1].stat.pts],
			[6, 0],
			"game state, before penalty application",
		);

		play.adjudicatePenalties(false);

		assert.deepStrictEqual(
			play.state.current.pts,
			[0, 0],
			"play state, after penalty application",
		);

		assert.deepStrictEqual(
			[game.team[0].stat.pts, game.team[1].stat.pts],
			[0, 0],
			"game state, after penalty application",
		);

		play.commit(false);

		assert.strictEqual(play.state.current.down, 2);
		assert.strictEqual(play.state.current.toGo, 7);
		assert.strictEqual(play.state.current.scrimmage, 80);

		assert.deepStrictEqual(
			play.state.current.pts,
			[0, 0],
			"play state, after commit",
		);
	});

	test("tackOn -> offsetting penalties, replay down", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 1;
		game.toGo = 10;
		game.scrimmage = 25;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("pass");
		const p = game.pickPlayer(game.o);

		const play = game.currentPlay;

		play.addEvent({
			type: "dropback",
			pbw: new Map(),
		});
		play.addEvent({
			type: "penalty",
			p,
			automaticFirstDown: false,
			name: "Holding",
			penYds: 10,
			spotYds: 21,
			t: game.o,
			tackOn: true,
		});
		play.addEvent({
			type: "penalty",
			p,
			automaticFirstDown: true,
			name: "Holding",
			penYds: 5,
			spotYds: undefined,
			t: game.d,
			tackOn: false,
		});
		play.addEvent({
			type: "pss",
			qb: p,
			target: p,
		});
		play.addEvent({
			type: "pssCmp",
			qb: p,
			target: p,
			yds: 21,
		});

		assert.strictEqual(
			play.state.current.scrimmage,
			46,
			"before penalty application",
		);

		play.commit(false);

		assert.strictEqual(play.state.current.down, 1);
		assert.strictEqual(play.state.current.toGo, 10);
		assert.strictEqual(play.state.current.scrimmage, 25);
	});
});

describe("game sim issues", () => {
	test("missed fg -> possession change", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 2;
		game.toGo = 7;
		game.scrimmage = 63;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("fieldGoal");
		const p = game.pickPlayer(game.o);

		const play = game.currentPlay;

		play.addEvent({
			type: "fg",
			p,
			made: false,
			distance: 54,
			late: false,
		});
		play.addEvent({
			type: "possessionChange",
			subtype: "missedFg",
			yds: -7,
		});

		play.commit(false);

		assert.strictEqual(play.state.current.o, 1);
		assert.strictEqual(play.state.current.down, 1);
		assert.strictEqual(play.state.current.toGo, 10);
		assert.strictEqual(play.state.current.scrimmage, 44);
	});

	test("run -> fumble recovered by offense -> lost down", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 2;
		game.toGo = 7;
		game.scrimmage = 63;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("fieldGoal");
		const pFumbled = game.pickPlayer(game.o);
		const pForced = game.pickPlayer(game.d);

		const play = game.currentPlay;

		play.addEvent({
			type: "rus",
			p: pFumbled,
			yds: 2,
		});
		play.addEvent({
			type: "fmb",
			pFumbled,
			pForced,
			yds: 1,
		});
		play.addEvent({
			type: "fmbRec",
			pFumbled,
			pRecovered: pFumbled,
			yds: 1,
			lost: false,
		});

		play.commit(false);

		assert.strictEqual(play.state.current.down, 3);
		assert.strictEqual(play.state.current.toGo, 3);
		assert.strictEqual(play.state.current.scrimmage, 67);
	});

	test("pass -> fumble recovered by offense -> lost down", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 2;
		game.toGo = 7;
		game.scrimmage = 63;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("fieldGoal");
		const pFumbled = game.pickPlayer(game.o);
		const pForced = game.pickPlayer(game.d);

		const play = game.currentPlay;

		play.addEvent({
			type: "dropback",
			pbw: new Map(),
		});
		play.addEvent({
			type: "fmb",
			pFumbled,
			pForced,
			yds: 1,
		});
		play.addEvent({
			type: "fmbRec",
			pFumbled,
			pRecovered: pFumbled,
			yds: 1,
			lost: false,
		});

		play.commit(false);

		assert.strictEqual(play.state.current.down, 3);
		assert.strictEqual(play.state.current.toGo, 5);
		assert.strictEqual(play.state.current.scrimmage, 65);
	});

	test("QB scramble counts as one down", async () => {
		const game = await initGameSim();
		game.o = 0;
		game.d = 1;
		game.down = 2;
		game.toGo = 7;
		game.scrimmage = 63;
		game.currentPlay = new Play(game);

		game.updatePlayersOnField("fieldGoal");
		const p = game.pickPlayer(game.o);

		const play = game.currentPlay;

		play.addEvent({
			type: "dropback",
			pbw: new Map(),
		});
		play.addEvent({
			type: "rus",
			p,
			yds: 2,
		});

		play.commit(false);

		assert.strictEqual(play.state.current.down, 3);
		assert.strictEqual(play.state.current.toGo, 5);
		assert.strictEqual(play.state.current.scrimmage, 65);
	});
});
