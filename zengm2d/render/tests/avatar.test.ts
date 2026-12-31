import { test } from "node:test";
import assert from "node:assert/strict";
import {
	AvatarAnimator,
	SPRINT_SPEED,
	STOP_SPEED,
	roleVisual,
	strideFrequency,
	type PoseSample,
} from "../src/avatar.ts";

const DT = 1 / 60;

/** Ecart entre deux caps, en degres, toujours dans (-180, 180] : un cap qui tourne ne fait pas le tour. */
const turnDeg = (from: number, to: number): number => {
	let delta = (to - from) % (Math.PI * 2);
	if (delta > Math.PI) {
		delta -= Math.PI * 2;
	} else if (delta < -Math.PI) {
		delta += Math.PI * 2;
	}
	return (delta * 180) / Math.PI;
};

const deg = (radians: number): number => (radians * 180) / Math.PI;

const run = (
	animator: AvatarAnimator,
	pid: number,
	steps: number,
	sample: PoseSample,
): ReturnType<AvatarAnimator["update"]> => {
	let pose = animator.update(pid, sample, DT);
	for (let i = 1; i < steps; i++) {
		pose = animator.update(pid, sample, DT);
	}
	return pose;
};

test("le cap converge vers la direction reelle du deplacement", () => {
	const animator = new AvatarAnimator();
	// Plein est : le cap se stabilise a 0 degre.
	const east = run(animator, 1, 30, { x: 5, y: 5, vx: 4, vy: 0 });
	assert.ok(Math.abs(turnDeg(0, east.heading)) < 5, `heading=${east.heading}`);

	// Puis plein sud : rotation progressive, jamais de quart de tour instantane.
	let maxStep = 0;
	let previous = east.heading;
	for (let i = 0; i < 30; i++) {
		const pose = animator.update(1, { x: 5, y: 5, vx: 0, vy: 4 }, DT);
		maxStep = Math.max(maxStep, Math.abs(turnDeg(previous, pose.heading)));
		previous = pose.heading;
	}
	assert.ok(
		maxStep < 60,
		`un cap ne peut pas tourner de ${maxStep.toFixed(1)} degres en une image`,
	);
	assert.ok(
		Math.abs(turnDeg(Math.PI / 2, previous)) < 8,
		`heading=${previous}`,
	);
});

test("un demi-tour passe par les cotes, pas par un saut de 360 degres", () => {
	const animator = new AvatarAnimator();
	run(animator, 7, 60, { x: 10, y: 10, vx: 5, vy: 0 });
	let heading = 0;
	for (let i = 0; i < 90; i++) {
		heading = animator.update(7, { x: 10, y: 10, vx: -5, vy: 0 }, DT).heading;
	}
	// Apres 1,5 s de demi-tour : cap a l'ouest (±180), converge sans franchir 180 d'un coup.
	assert.ok(Math.abs(Math.sin(heading)) < 0.02, `cap final=${deg(heading)}`);
	assert.ok(Math.cos(heading) < 0, "le joueur doit regarder a l'ouest");
});

test("a l'arret le joueur regarde la balle, le porteur garde son cap", () => {
	const animator = new AvatarAnimator();
	// Joueur plante, balle au nord de lui (y plus petit = haut du terrain).
	const pose = run(animator, 2, 60, {
		x: 10,
		y: 10,
		vx: 0,
		vy: 0,
		focusX: 10,
		focusY: 4,
	});
	assert.ok(
		Math.abs(turnDeg(-Math.PI / 2, pose.heading)) < 8,
		`heading=${deg(pose.heading)}`,
	);

	// Porteur plante : il ne se met pas a fixer la balle qu'il tient dans les mains.
	const handler = new AvatarAnimator();
	run(handler, 3, 30, { x: 8, y: 8, vx: 3, vy: 0, handling: true });
	const before = handler.update(
		3,
		{ x: 8, y: 8, vx: 0, vy: 0, handling: true, focusX: 8, focusY: 2 },
		DT,
	);
	let after = before;
	for (let i = 0; i < 40; i++) {
		after = handler.update(
			3,
			{ x: 8, y: 8, vx: 0, vy: 0, handling: true, focusX: 8, focusY: 2 },
			DT,
		);
	}
	assert.ok(
		Math.abs(turnDeg(before.heading, after.heading)) < 1,
		"le porteur ne doit pas pivoter vers sa propre balle",
	);
});

test("le torse pousse en avant en acceleration et freine en deceleration", () => {
	const animator = new AvatarAnimator();
	animator.update(4, { x: 1, y: 1, vx: 0, vy: 0 }, 0);
	let accelerating = null;
	let speed = 0;
	for (let i = 0; i < 20; i++) {
		speed += 0.4;
		accelerating = animator.update(4, { x: 1, y: 1, vx: speed, vy: 0 }, DT);
	}
	assert.ok(accelerating.lean > 0.3, `lean=${accelerating.lean}`);

	let braking = null;
	for (let i = 0; i < 20; i++) {
		speed -= 0.4;
		braking = animator.update(
			4,
			{ x: 1, y: 1, vx: Math.max(0, speed), vy: 0 },
			DT,
		);
	}
	assert.ok(braking.lean < -0.3, `lean=${braking.lean}`);
	for (const pose of [accelerating, braking]) {
		assert.ok(
			pose.lean >= -1 && pose.lean <= 1,
			"l'inclinaison doit rester normalisee",
		);
	}
});

test("la foulée avance avec la distance et se fige a l'arret", () => {
	assert.equal(strideFrequency(0), 0);
	assert.equal(strideFrequency(STOP_SPEED), 0);
	assert.ok(strideFrequency(6) > strideFrequency(2));
	// Une frequence de pas humaine reste bornee meme au sprint.
	assert.ok(
		strideFrequency(SPRINT_SPEED) < 2.8,
		`freq=${strideFrequency(SPRINT_SPEED)}`,
	);

	const cyclesOver = (pid: number, speed: number, seconds: number) => {
		const animator = new AvatarAnimator();
		const frames = Math.round(seconds / DT);
		let phase = animator.update(
			pid,
			{ x: 0, y: 5, vx: speed, vy: 0 },
			DT,
		).stride;
		let cycles = 0;
		for (let i = 0; i < frames; i++) {
			const next = animator.update(
				pid,
				{ x: speed * (i + 1) * DT, y: 5, vx: speed, vy: 0 },
				DT,
			).stride;
			let delta = next - phase;
			if (delta < 0) {
				delta += 1;
			}
			cycles += delta;
			phase = next;
		}
		return { cycles, distance: speed * seconds };
	};

	const jog = cyclesOver(10, 2, 3);
	const sprint = cyclesOver(11, 6, 3);
	assert.ok(jog.cycles > 1.5 && jog.cycles < 6, `pas en jog=${jog.cycles}`);
	assert.ok(
		sprint.cycles > jog.cycles,
		"un sprint doit faire plus de pas qu'un jog",
	);
	// Foulee plus longue a grande vitesse : moins de pas par metre parcouru.
	assert.ok(sprint.cycles / sprint.distance < jog.cycles / jog.distance);

	// Plante : la phase ne bouge plus, les appuis restent poses.
	const still = new AvatarAnimator();
	const first = still.update(12, { x: 5, y: 5, vx: 0, vy: 0 }, DT);
	let sameStride = true;
	let sameFeet = true;
	for (let i = 0; i < 120; i++) {
		const pose = still.update(12, { x: 5, y: 5, vx: 0, vy: 0 }, DT);
		sameStride &&= pose.stride === first.stride;
		sameFeet &&= pose.footL === first.footL && pose.footR === first.footR;
	}
	assert.ok(sameStride, "la foulée doit se figer a l'arret");
	assert.ok(sameFeet, "les appuis ne doivent plus glisser a l'arret");
});

test("le temps ne s'ecoule pas sur une image redessinee ou un saut", () => {
	const animator = new AvatarAnimator();
	const moving = { x: 3, y: 3, vx: 5, vy: 0 };
	const first = animator.update(5, moving, DT);
	assert.equal(animator.update(5, moving, 0), first, "dt nul = meme pose");
	assert.equal(
		animator.update(5, moving, -DT),
		first,
		"dt negatif = meme pose",
	);
	assert.equal(
		animator.update(5, moving, 120),
		first,
		"un seek ne doit pas teleporter la foulée",
	);

	// Pause puis reprise : la foulée repart de ou elle etait, sans a-coup.
	const before = animator.update(5, { x: 3, y: 3, vx: 0, vy: 0 }, DT);
	animator.update(5, { x: 3, y: 3, vx: 0, vy: 0 }, 0);
	const resumed = animator.update(5, { x: 3, y: 3, vx: 0, vy: 0 }, DT);
	assert.ok(Math.abs(resumed.stride - before.stride) < 1e-9);
});

test("reset recalcule l'orientation instantement", () => {
	const animator = new AvatarAnimator();
	run(animator, 6, 60, { x: 1, y: 9, vx: 4, vy: 0 });
	animator.reset();
	const snapped = animator.update(6, { x: 1, y: 9, vx: -4, vy: 0 }, DT);
	assert.ok(
		Math.abs(turnDeg(Math.PI, snapped.heading)) < 1,
		"un nouveau joueur ne fait pas demi-tour progressivement",
	);
});

test("le ballon porte est dans la main et rebondit au sol", () => {
	const animator = new AvatarAnimator();
	const sample = (i: number): PoseSample => ({
		x: 14 + i * 0.05,
		y: 7.5,
		vx: 3,
		vy: 0,
		handling: true,
		focusX: 14,
		focusY: 2,
	});
	const heights: number[] = [];
	const offsets: number[] = [];
	for (let i = 0; i < 240; i++) {
		const at = sample(i);
		const pose = animator.update(8, at, DT);
		assert.ok(pose.ball, "le porteur doit avoir un ballon");
		const offset = Math.hypot(pose.ball.x - at.x, pose.ball.y - at.y);
		// A portee de main, jamais colle au centre du torse ni a 1 m.
		assert.ok(offset > 0.2 && offset < 0.8, `distance main=${offset}`);
		assert.ok(
			pose.ball.z >= 0.04 && pose.ball.z <= 0.85,
			`hauteur=${pose.ball.z}`,
		);
		heights.push(pose.ball.z);
		offsets.push(offset);
	}
	// Ca rebondit : la balle descend presque au sol et remonte a hauteur de
	// hanche (~0,8 m, pas au-dessus de la tete), et s'ecarte du jeton.
	assert.ok(Math.min(...heights) < 0.15, `plus basse=${Math.min(...heights)}`);
	assert.ok(Math.max(...heights) > 0.65, `plus haute=${Math.max(...heights)}`);
	assert.ok(
		Math.max(...offsets) > 0.6,
		`ballon trop colle au jeton : ${Math.max(...offsets).toFixed(2)} m`,
	);

	// Sans ballon, plus de dribble : le rendu suit la balle reelle du moteur.
	assert.equal(
		animator.update(8, { x: 26, y: 7.5, vx: 3, vy: 0 }, DT).ball,
		null,
	);
});

test("aucun NaN avec des entrees degenerees", () => {
	const animator = new AvatarAnimator();
	const edgeCases: Array<[number, PoseSample, number]> = [
		[20, { x: 0, y: 0, vx: 0, vy: 0 }, DT],
		[21, { x: 0, y: 0, vx: 0, vy: 0, focusX: 0, focusY: 0 }, DT],
		[22, { x: 14, y: 7.5, vx: 0, vy: 0, focusX: 14, focusY: 7.5 }, DT],
		[23, { x: 25, y: 15, vx: -0.0001, vy: 0.0001, handling: true }, DT],
		[24, { x: 0, y: 0, vx: 0, vy: 0 }, 0],
		[25, { x: 1e4, y: -1e4, vx: 40, vy: -40 }, DT],
	];
	for (const [pid, sample, dt] of edgeCases) {
		const pose = animator.update(pid, sample, dt);
		for (const [key, value] of Object.entries(pose)) {
			if (typeof value === "number") {
				assert.ok(Number.isFinite(value), `pid ${pid}, ${key}=${value}`);
			}
		}
		if (pose.ball) {
			assert.ok(
				Number.isFinite(pose.ball.x) &&
					Number.isFinite(pose.ball.y) &&
					Number.isFinite(pose.ball.z),
			);
		}
	}
	// Vitesse nulle = joueur plante : pas de foulée ni d'inclinaison.
	const idle = animator.update(26, { x: 5, y: 5, vx: 0, vy: 0 }, DT);
	assert.equal(idle.duty, 0);
	assert.equal(idle.lean, 0);
	// Le joueur 25 va tres vite mais reste dans les bornes visualisees.
	const fast = animator.update(25, { x: 1e4, y: -1e4, vx: 40, vy: -40 }, DT);
	assert.equal(fast.duty, 1);
	assert.ok(fast.stride >= 0 && fast.stride < 1);
});

test("prune oublie les joueurs sortis sans casser les autres", () => {
	const animator = new AvatarAnimator();
	run(animator, 30, 30, { x: 1, y: 1, vx: 3, vy: 0 });
	run(animator, 31, 30, { x: 2, y: 2, vx: 0, vy: 3 });
	// Sur l'image courante, seul 30 est encore sur le terrain.
	animator.prune([30]);
	// 31 est sorti puis revenu : il doit se recaler immediatement sur sa vitesse.
	const back = animator.update(31, { x: 2, y: 2, vx: -4, vy: 0 }, DT);
	assert.ok(
		Math.abs(turnDeg(Math.PI, back.heading)) < 1,
		"un joueur de retour ne repart pas de l'ancien cap",
	);
	// 30 n'a pas ete touche par le tri : il tourne progressivement.
	const kept = animator.update(30, { x: 1.05, y: 1, vx: 0, vy: 4 }, DT);
	assert.ok(
		Math.abs(turnDeg(0, kept.heading)) < 40,
		`heading=${deg(kept.heading)}`,
	);
});

test("un match rejoue donne la meme animation que la premiere lecture", () => {
	// Le rendu doit rester reproductible : memes frames, memes poses.
	const frames: Array<{
		x: number;
		y: number;
		vx: number;
		vy: number;
		handling: boolean;
	}> = [];
	let x = 4;
	for (let i = 0; i < 300; i++) {
		const vx = i < 120 ? 5 : i < 200 ? 0 : -3;
		x += vx * DT;
		frames.push({
			x,
			y: 7 + Math.sin(i / 30) * 2,
			vx,
			vy: i < 120 ? 0 : 1.5,
			handling: i > 150,
		});
	}
	const playback = (animator: AvatarAnimator) => {
		const poses: string[] = [];
		for (const frame of frames) {
			const pose = animator.update(40, frame, DT);
			poses.push(
				[
					pose.heading,
					pose.lean,
					pose.stride,
					pose.footL,
					pose.bob,
					pose.ball?.z ?? -1,
				]
					.map((value) => Math.round(value * 1e6) / 1e6)
					.join(","),
			);
		}
		return poses.join(";");
	};
	const first = playback(new AvatarAnimator());
	const second = playback(new AvatarAnimator());
	assert.equal(first, second);
});

/**
 * La fatigue doit se voir. Le moteur la calcule deja (acceleration, adresse) ;
 * ces tests verifient que l'animateur la traduit en pose — et qu'il ne invente
 * rien quand la frame ne porte pas de stamina (trajectoires enregistrees avant).
 */
const runPose = (stamina: number | undefined, ticks: number) => {
	const animator = new AvatarAnimator();
	let maxFoot = 0;
	let maxBob = 0;
	let last = { footL: 0, bob: 0, lean: 0 };
	let x = 0;
	for (let i = 0; i < ticks; i++) {
		x += 4 * DT; // 4 m/s constant : pas d'acceleration, seul le regime compte
		const sample: PoseSample = { x, y: 5, vx: 4, vy: 0, stamina };
		last = animator.update(1, sample, DT);
		maxFoot = Math.max(maxFoot, Math.abs(last.footL));
		maxBob = Math.max(maxBob, Math.abs(last.bob));
	}
	return { maxFoot, maxBob, lean: last.lean };
};

test("fatigue : un joueur vide a la foulee plus courte et le corps plus tasse", () => {
	const frais = runPose(100, 240);
	const vide = runPose(5, 240);
	assert.ok(
		frais.maxFoot > 0,
		"temoin de mesure : aucune amplitude de foulee chez le joueur frais",
	);
	assert.ok(
		vide.maxFoot < frais.maxFoot * 0.85,
		`foulee a peine raccourcie : ${vide.maxFoot.toFixed(3)} vs ${frais.maxFoot.toFixed(3)}`,
	);
	assert.ok(
		vide.maxBob < frais.maxBob * 0.6,
		`monte-du-corps a peine amorti : ${vide.maxBob.toFixed(4)}`,
	);
	assert.ok(
		vide.lean > frais.lean + 0.1,
		`torse a peine incline : ${vide.lean.toFixed(2)} vs ${frais.lean.toFixed(2)}`,
	);
});

test("fatigue : plante, un joueur vide respire plus fort", () => {
	const amplitude = (stamina: number) => {
		const animator = new AvatarAnimator();
		let max = 0;
		for (let i = 0; i < 400; i++) {
			max = Math.max(
				max,
				Math.abs(
					animator.update(
						1,
						{ x: 9, y: 5, vx: 0, vy: 0, stamina, focusX: 14, focusY: 5 },
						DT,
					).bob,
				),
			);
		}
		return max;
	};
	const frais = amplitude(100);
	const vide = amplitude(5);
	assert.ok(
		frais > 0,
		"temoin : aucune respiration au repos chez le joueur frais",
	);
	assert.ok(
		vide > frais * 2,
		`respiration a peine accentuee : ${vide.toFixed(4)} vs ${frais.toFixed(4)}`,
	);
});

test("fatigue : une frame sans stamina se dessine fraiche, pas casse", () => {
	const animator = new AvatarAnimator();
	const sans = animator.update(1, { x: 1, y: 2, vx: 4, vy: 0 }, 1 / 60);
	const frais = new AvatarAnimator().update(
		1,
		{ x: 1, y: 2, vx: 4, vy: 0, stamina: 100 },
		1 / 60,
	);
	assert.deepEqual(sans, frais);
});

/**
 * La grammaire des roles est une seule table partagee par les trois renderers ;
 * ce test pincent la table, les tests Canvas pincent le rendu reel.
 */
test("roleVisual : chaque role du moteur a sa marque, les autres restent neutres", () => {
	assert.equal(roleVisual("SCREEN").halo, true);
	assert.equal(roleVisual("CUT").trail, 1);
	assert.equal(roleVisual("CONTEST").outline, 1);
	assert.ok(roleVisual("CONTEST").outline > roleVisual("DENY").outline);
	assert.ok(roleVisual("DENY").outline > roleVisual("TRAIL").outline);
	assert.ok(roleVisual("TRAIL").outline > roleVisual("HELP").outline);
	for (const quiet of ["SPOT", "HANDLER", "IDLE"]) {
		const v = roleVisual(quiet);
		assert.equal(v.outline + v.trail, 0, `${quiet} doit etre neutre`);
		assert.equal(v.halo, false, `${quiet} ne doit pas avoir de halo`);
	}
	// Un role inconnu (ou absent d'une trajectoire ancienne) ne doit rien dessiner.
	assert.equal(roleVisual("INCONNU").outline, 0);
	assert.equal(roleVisual(undefined).halo, false);
});

test("les couvertures sur ecran ont chacune sa marque, et l'inconnu reste neutre", () => {
	// Le moteur 1.12.0 decide drop / switch / glace (et le tag du roll sous glace).
	// Une couverture qui se rend comme une autre n'est pas une decision lisible —
	// et une marque trop forte noierait la contestation du tir, qui reste le repere
	// maximal de la grammaire.
	const pressure = (state: string) => roleVisual(state).outline;
	const grades: number[] = ["DROP", "SWITCH", "ICE", "TAG"].map(pressure);
	for (const grade of grades) {
		assert.ok(
			grade > 0 && grade < pressure("CONTEST"),
			`grade hors bornes: ${grade}`,
		);
	}
	assert.equal(
		new Set(grades).size,
		4,
		"deux couvertures partagent la meme marque",
	);
	assert.deepEqual(roleVisual("POSSESSION_INCONNUE"), {
		outline: 0,
		halo: false,
		trail: 0,
	});
});

test("geste : le tir monte les mains et le saut, la passe tend les bras", () => {
	const shooter = new AvatarAnimator().update(
		1,
		{
			x: 5,
			y: 5,
			vx: 0,
			vy: 0,
			handling: false,
			action: "SHOOT",
			actionProgress: 0.5,
			jumpZ: 0.38,
		},
		DT,
	);
	assert.equal(shooter.gesture, "shoot");
	assert.ok(shooter.handL.f > 0.4 && shooter.handR.f > 0.4);
	assert.ok(shooter.jump > 0.7, `jump=${shooter.jump}`);
	const passer = new AvatarAnimator().update(
		2,
		{ x: 5, y: 5, vx: 0, vy: 0, action: "PASS", actionProgress: 0.9 },
		DT,
	);
	assert.equal(passer.gesture, "pass");
	assert.ok(passer.handL.f > 0.6 && passer.handR.f > 0.6);
	assert.equal(passer.jump, 0);
	// Un porteur tient la main forte sur le ballon (cote +).
	const handler = new AvatarAnimator().update(
		3,
		{ x: 5, y: 5, vx: 0, vy: 0, handling: true },
		DT,
	);
	assert.ok(handler.handR.f > 0.4 && handler.handR.s > 0.4);
});

test("facing : un defenseur qui glisse garde le buste vers le ballon, un coureur suit sa vitesse", () => {
	// Vitesse vers -y (sud), corps tourne vers +x (est) : ecart 90 deg > 75 ->
	// le buste reste vers le ballon (sliding defense), pas vers le deplacement.
	const slider = new AvatarAnimator().update(
		1,
		{ x: 5, y: 5, vx: 0, vy: -4, facing: 0 },
		1 / 60,
	);
	assert.ok(
		Math.abs(turnDeg(0, slider.heading)) < 5,
		`glissement : buste ${slider.heading.toFixed(2)} rad au lieu de 0`,
	);
	// Meme cap, mais direction a 30 deg de l'orientation : on suit la course.
	const runner = new AvatarAnimator().update(
		2,
		{
			x: 5,
			y: 5,
			vx: Math.cos(Math.PI / 6) * 4,
			vy: Math.sin(Math.PI / 6) * 4,
			facing: 0,
		},
		1 / 60,
	);
	assert.ok(
		Math.abs(turnDeg(Math.PI / 6, runner.heading)) < 5,
		`course : buste ${runner.heading.toFixed(2)} rad`,
	);
	// A l'arret, `facing` remplace le focus (le porteur regarde le panier).
	const idle = new AvatarAnimator().update(
		3,
		{ x: 5, y: 5, vx: 0, vy: 0, handling: true, facing: Math.PI / 2 },
		1 / 60,
	);
	assert.ok(Math.abs(turnDeg(Math.PI / 2, idle.heading)) < 5);
});

test("geste : un rebondeur monte les deux mains larges et saute", () => {
	const pose = new AvatarAnimator().update(
		1,
		{
			x: 5,
			y: 5,
			vx: 0,
			vy: 0,
			action: "REBOUND",
			actionProgress: 0.5,
			jumpZ: 0.3,
		},
		DT,
	);
	assert.equal(pose.gesture, "rebound");
	assert.ok(pose.handL.s < -0.2 && pose.handR.s > 0.2);
	assert.ok(pose.jump > 0.5);
});

test("posture : un poseur d'ecran et un defenseur qui conteste elargissent la base", () => {
	const neutral = new AvatarAnimator().update(
		1,
		{ x: 5, y: 5, vx: 0, vy: 0, state: "SPOT" },
		DT,
	);
	assert.equal(neutral.stance, 0);
	const screen = new AvatarAnimator().update(
		2,
		{ x: 5, y: 5, vx: 0, vy: 0, state: "SCREEN" },
		DT,
	);
	assert.equal(screen.stance, 1);
	assert.ok(Math.abs(screen.handL.s) > Math.abs(neutral.handL.s));
	const contest = new AvatarAnimator().update(
		3,
		{ x: 5, y: 5, vx: 0, vy: 0, state: "CONTEST" },
		DT,
	);
	assert.ok(contest.stance >= 0.5 && contest.stance <= 1);
	// Un porteur garde la posture neutre meme si l'etat est defensif.
	const handler = new AvatarAnimator().update(
		4,
		{ x: 5, y: 5, vx: 0, vy: 0, handling: true, state: "SCREEN" },
		DT,
	);
	assert.equal(handler.stance, 0);
});

test("geste : le receveur tend les mains vers le ballon pendant le vol", () => {
	const early = new AvatarAnimator().update(
		1,
		{ x: 5, y: 5, vx: 0, vy: 0, action: "RECEIVE", actionProgress: 0.1 },
		DT,
	);
	assert.equal(early.gesture, "receive");
	assert.ok(early.handL.f > 0.4 && early.handR.f > 0.4);
	assert.ok(early.handL.s < -0.15 && early.handR.s > 0.15);
	const late = new AvatarAnimator().update(
		2,
		{ x: 5, y: 5, vx: 0, vy: 0, action: "RECEIVE", actionProgress: 0.9 },
		DT,
	);
	assert.ok(late.handL.f < early.handL.f, "les mains se ramenent a l'arrivee");
});
