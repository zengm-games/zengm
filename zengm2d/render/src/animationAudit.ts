/**
 * Clauses d'audit de l'animation — logique pure, separee de la prise de mesure.
 *
 * Le harnais (`render/pixi/tools/verify-pixi.mjs`) ne fait que collecter des
 * echantillons dans le navigateur et les renvoyer ; tout ce qui decide est ici,
 * donc testable sans navigateur et sans GPU. C'est la correction de
 * `feetFrozen` qui a motive la sortie : la clause comparait « le joueur a-t-il
 * jamais depasse 1 m/s sur la fenetre » (un seul echantillon suffisait) a
 * « l'appui a-t-il parcouru moins d'un pixel sur TOUTE la fenetre ». Un joueur
 * colle au parquet pendant deux secondes, fait une saillance a 1,2 m/s, etait
 * signale comme glissant — et le defaut reel (courir avec les appuis figes)
 * restait noye dans ces faux positifs.
 */

export type AnimationSample = {
	tick: number;
	/** Vitesse du joueur, m/s (pose calculee par l'animateur). */
	speed: number;
	/** Phase de foulee [0..1[. */
	stride: number;
	/** Position ecran de l'appui avant, px. */
	footFront: number;
	heading: number;
	lean: number;
	footL: number;
	spriteHeading: number;
	spriteX: number;
	stretch: number;
	/** Le sprite vectoriel est actif (un sprite riche ne pivote pas, par conception). */
	vector: boolean;
	hasBall: boolean;
	ballZ: number;
};

export type FeetFrozenDiagnostic = {
	pid: number;
	runSamples: number;
	windowSamples: number;
	speedMax: number;
	footRange: number;
	strideRange: number;
	cycles: number;
};

export type AnimationAudit = {
	maxTurnRateDegreesPerGameSecond: number;
	strideWhileStopped: number;
	cyclesSeen: number;
	animatedPlayers: number;
	feetFrozen: number;
	nonFinite: number;
	poseNotApplied: number;
	dribbleSamples: number;
	dribbleSpread: number;
	/** Joueurs juges par `feetFrozen` (le reste de la fenetre ne courait pas). */
	feetJudgedPlayers: number;
	/** Qui est signale et sur quels echantillons — voir `FeetFrozenDiagnostic`. */
	feetFrozenDiagnostics: FeetFrozenDiagnostic[];
};

/** Au-dela de cette vitesse on considere que le joueur court (m/s). */
const RUN_SPEED_MPS = 1;
/** En dessous de ce nombre d'echantillons en course, le joueur n'est pas juge. */
const MIN_RUNNING_SAMPLES = 2;
/** Excursion minimale de l'appui, en pixels, pour ne pas etre dit fige. */
const FOOT_EXCURSION_PX = 1;
/** Un joueur qui parcourt le terrain sans cycles de foulee est un autre defaut. */
const ANIMATED_CYCLES = 0.5;

const deg = (radians: number): number => (radians * 180) / Math.PI;
const wrap = (value: number): number => ((value + 540) % 360) - 180;

/**
 * Audite une serie d'echantillons par joueur. `players` et `samples` sont
 * fournis par l'appelant (c'est lui qui sait combien de joueurs et d'images il a
 * observes) ; ce module ne produit que les compteurs de clauses.
 */
export const auditAnimation = (
	series: Map<number, AnimationSample[]>,
): AnimationAudit => {
	let maxTurnRate = 0;
	let strideWhileStopped = 0;
	let nonFinite = 0;
	let poseNotApplied = 0;
	let feetFrozen = 0;
	let feetJudgedPlayers = 0;
	let animatedPlayers = 0;
	let cyclesSeen = 0;
	const dribbleHeights: number[] = [];
	const frozenDiagnostics: FeetFrozenDiagnostic[] = [];

	for (const [pid, list] of series) {
		if (!list || list.length < 2) continue;
		let cycles = 0;
		let moved = false;
		let runFootMin = Infinity;
		let runFootMax = -Infinity;
		let runSamples = 0;
		let speedMax = 0;
		let strideMin = Infinity;
		let strideMax = -Infinity;

		for (let i = 0; i < list.length; i++) {
			const sample = list[i];
			const previous = i === 0 ? null : list[i - 1];
			for (const value of [
				sample.heading,
				sample.lean,
				sample.stride,
				sample.footL,
				sample.spriteX,
				sample.spriteHeading,
				sample.stretch,
				sample.speed,
			]) {
				if (!Number.isFinite(value)) nonFinite++;
			}
			if (
				sample.vector &&
				Math.abs(wrap(deg(sample.spriteHeading - sample.heading))) > 1e-6
			)
				poseNotApplied++;
			if (sample.hasBall) dribbleHeights.push(sample.ballZ);

			// La course est jugee sur les echantillons OU le joueur court, pas sur
			// la fenetre entiere : un appui qui ne bouge pas pendant qu'on rampe
			// n'est pas un joueur qui glisse.
			if (sample.speed > RUN_SPEED_MPS) {
				moved = true;
				runSamples++;
				speedMax = Math.max(speedMax, sample.speed);
				runFootMin = Math.min(runFootMin, sample.footFront);
				runFootMax = Math.max(runFootMax, sample.footFront);
			}
			strideMin = Math.min(strideMin, sample.stride);
			strideMax = Math.max(strideMax, sample.stride);
			if (!previous) continue;

			const gameSeconds = (sample.tick - previous.tick) / 60;
			if (gameSeconds > 0) {
				maxTurnRate = Math.max(
					maxTurnRate,
					Math.abs(wrap(deg(sample.spriteHeading - previous.spriteHeading))) /
						gameSeconds,
				);
			}
			let delta = sample.stride - previous.stride;
			if (delta < -0.5) delta += 1;
			cycles += Math.max(0, delta);
			if (sample.speed <= 0.35 && previous.speed <= 0.35) {
				strideWhileStopped = Math.max(strideWhileStopped, Math.abs(delta));
			}
		}

		cyclesSeen += cycles;
		if (runSamples >= MIN_RUNNING_SAMPLES) {
			feetJudgedPlayers++;
			if (runFootMax - runFootMin < FOOT_EXCURSION_PX) {
				feetFrozen++;
				// Qui, et sur quels echantillons : sans ça, la clause est rouge et
				// on ne peut pas dire si le defaut est dans la mesure ou dans le rendu.
				frozenDiagnostics.push({
					pid: Number(pid),
					runSamples,
					windowSamples: list.length,
					speedMax,
					footRange: Math.round((runFootMax - runFootMin) * 100) / 100,
					strideRange: Math.round((strideMax - strideMin) * 100) / 100,
					cycles: Math.round(cycles * 100) / 100,
				});
			}
		}
		if (moved && cycles > ANIMATED_CYCLES) animatedPlayers++;
	}

	return {
		maxTurnRateDegreesPerGameSecond: Math.round(maxTurnRate),
		strideWhileStopped: Math.round(strideWhileStopped * 1e9) / 1e9,
		cyclesSeen: Math.round(cyclesSeen * 10) / 10,
		animatedPlayers,
		feetFrozen,
		nonFinite,
		poseNotApplied,
		dribbleSamples: dribbleHeights.length,
		dribbleSpread: dribbleHeights.length
			? Math.round(
					(Math.max(...dribbleHeights) - Math.min(...dribbleHeights)) * 100,
				) / 100
			: 0,
		feetJudgedPlayers,
		feetFrozenDiagnostics: frozenDiagnostics,
	};
};
