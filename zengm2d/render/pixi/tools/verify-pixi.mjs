#!/usr/bin/env node
/** Verification du moteur PixiJS : chargement, fps, console, capture. */
import { createServer } from "node:http";
import {
	existsSync,
	mkdirSync,
	readFileSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { auditAnimation } from "../../src/animationAudit.ts";

const here = dirname(fileURLToPath(import.meta.url));
const renderRoot = join(here, "..", "..");
const projectRoot = join(renderRoot, "..");
mkdirSync(join(projectRoot, "reports", "screenshots"), { recursive: true });
const types = {
	".html": "text/html",
	".js": "text/javascript",
	".mjs": "text/javascript",
	".json": "application/json",
};
const server = createServer((request, response) => {
	const path = normalize(
		decodeURIComponent(new URL(request.url, "http://x").pathname),
	).replace(/^\/+/, "");
	const file = join(projectRoot, path);
	if (
		!file.startsWith(projectRoot) ||
		!existsSync(file) ||
		statSync(file).isDirectory()
	) {
		response.writeHead(404);
		response.end();
		return;
	}
	response.writeHead(200, {
		"content-type": types[extname(file)] ?? "application/octet-stream",
	});
	response.end(readFileSync(file));
});
await new Promise((resolve) => server.listen(0, resolve));
const port = server.address().port;
const useGpu = process.argv.includes("--gpu");
const browser = await chromium.launch({
	headless: true,
	args: useGpu
		? ["--use-angle=metal", "--enable-unsafe-swiftshader"]
		: ["--disable-lcd-text"],
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const errors = [];
page.on("pageerror", (error) => errors.push(String(error).slice(0, 300)));
page.on("console", (message) => {
	if (message.type() === "error") errors.push(message.text().slice(0, 300));
});
await page.goto(`http://127.0.0.1:${port}/render/pixi/demo/index.html`, {
	waitUntil: "load",
});
console.log(
	"Mode GPU :",
	useGpu ? "angle/metal" : "software (defaut headless)",
);
await page.waitForFunction(() => window.zengm2dPixi?.ready === true, null, {
	timeout: 20000,
});
await page.waitForTimeout(2500);
/**
 * `--tick=N` saute a un instant donne de temps de jeu. Sans cela la capture tombe
 * toujours en debut de premier quart-temps, la ou ni les roles (ecran, coupe) ni
 * la fatigue ne sont installes — donc la comparaison visuelle etait impossible.
 */
const tickArg = process.argv.find((arg) => arg.startsWith("--tick="));
const seekToTick = async () => {
	if (!tickArg) {
		return;
	}
	const wanted = Number(tickArg.slice("--tick=".length));
	if (!Number.isFinite(wanted) || wanted < 0) {
		return;
	}
	// Re-emi juste avant la capture : la lecture continue entre temps, et un seek
	// place avant la mesure de fps derivait de ~1 500 ticks (26 s de jeu).
	await page.evaluate((t) => {
		const api = window.zengm2dPixi;
		api.seekFraction(Math.max(0, Math.min(1, t / api.maxTick)));
	}, wanted);
	await page.waitForTimeout(120);
};
const display = await page.evaluate(async () => {
	const deltas = [];
	let last = performance.now();
	const start = last;
	await new Promise((resolve) => {
		const tick = (now) => {
			deltas.push(now - last);
			last = now;
			if (now - start > 2000) {
				resolve();
				return;
			}
			requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
	});
	const sorted = deltas.slice(1).sort((a, b) => a - b);
	const p50 = sorted[Math.floor(sorted.length / 2)] ?? 0;
	return {
		fps: p50 > 0 ? Math.round((1000 / p50) * 10) / 10 : 0,
		frames: deltas.length,
		tick: window.zengm2dPixi.tick,
		maxTick: window.zengm2dPixi.maxTick,
	};
});
await seekToTick();
// Les marques de role appliquees a l'instant capture, en chiffres : une image
// seule ne prouve pas que les trois renderers recoivent la meme grammaire.
if (tickArg) {
	const marks = await page.evaluate(() => {
		const api = window.zengm2dPixi;
		return api.pids
			.map((pid) => {
				const sprite = api.probeSprite(pid);
				return sprite
					? {
							pid,
							halo: sprite.halo,
							trail: sprite.trail,
							outline: sprite.outline,
						}
					: null;
			})
			.filter((m) => m && (m.halo || m.trail || m.outline));
	});
	console.log("Marques de role a l'instant capture :", JSON.stringify(marks));
}
await page.screenshot({
	path: join(
		projectRoot,
		"reports",
		"screenshots",
		tickArg
			? `07-pixi-render-tick-${tickArg.slice("--tick=".length)}.png`
			: "07-pixi-render-1920x1080.png",
	),
});
// Pause + reprise + vitesse : interactions de base
const interactions = await page.evaluate(async () => {
	window.zengm2dPixi.pause();
	const paused = window.zengm2dPixi.tick;
	await new Promise((resolve) => setTimeout(resolve, 300));
	const stillPaused = window.zengm2dPixi.tick;
	window.zengm2dPixi.play();
	window.zengm2dPixi.setSpeed(8);
	await new Promise((resolve) => setTimeout(resolve, 400));
	const after = window.zengm2dPixi.tick;
	return {
		paused,
		stillPaused,
		pauseWorks: stillPaused === paused,
		speedWorks: after > stillPaused,
	};
});
const expected404 = /sprites\/|weights\.json|404/;
const unexpectedErrors = errors.filter(
	(message) => !expected404.test(message) || !/404/.test(message),
);
// Animation : on lit l'etat reel du graphe de scene (rotations, appuis, phases),
// jamais des pixels. Une pose calculee mais jamais appliquee serait invisible.
// Le navigateur ne fait que collecter ; les clauses sont decidees dans
// `src/animationAudit.ts`, hors navigateur, donc testables sans GPU.
const collected = await page.evaluate(async () => {
	const api = window.zengm2dPixi;
	const pids = api.pids;
	const series = {};
	const deadline = performance.now() + 2500;
	let frames = 0;
	await new Promise((resolve) => {
		const step = () => {
			for (const pid of pids) {
				const pose = api.probePose(pid);
				const sprite = api.probeSprite(pid);
				if (!pose || !sprite) continue;
				(series[pid] ??= []).push({
					tick: api.tick,
					speed: pose.speed,
					stride: pose.stride,
					footFront: sprite.footFront,
					heading: pose.heading,
					lean: pose.lean,
					footL: pose.footL,
					spriteHeading: sprite.heading,
					spriteX: sprite.x,
					stretch: sprite.stretch,
					vector: sprite.vector,
					hasBall: !!pose.ball,
					ballZ: pose.ball ? pose.ball.z : 0,
				});
			}
			frames++;
			if (performance.now() > deadline) {
				resolve();
				return;
			}
			requestAnimationFrame(step);
		};
		requestAnimationFrame(step);
	});
	return { pids, frames, series };
});
const animation = {
	players: collected.pids.length,
	samples: collected.frames,
	...auditAnimation(
		new Map(
			Object.entries(collected.series).map(([pid, list]) => [
				Number(pid),
				list,
			]),
		),
	),
};
const animationOk =
	animation.players === 10 &&
	animation.nonFinite === 0 &&
	animation.poseNotApplied === 0 &&
	// Un joueur ne peut pas pivoter plus vite qu'un demi-tour par dixieme de
	// seconde de jeu : au-dela, le cap teleporte au lieu de tourner.
	animation.maxTurnRateDegreesPerGameSecond < 2200 &&
	animation.strideWhileStopped === 0 &&
	animation.feetFrozen === 0 &&
	// Garde anti-creux : `feetFrozen === 0` ne vaut rien si personne n'a ete juge.
	// Sans elle, restreindre la clause aux joueurs vraiment en course pourrait
	// simplement rendre la verification muette.
	animation.feetJudgedPlayers >= 3 &&
	animation.animatedPlayers >= 3 &&
	animation.cyclesSeen >= 3 &&
	animation.dribbleSamples > 0 &&
	animation.dribbleSpread > 0.1;
const report = {
	schema: "zengm2d.pixi-verification.v1",
	generatedAt: new Date().toISOString(),
	browser: await browser.version(),
	display,
	interactions,
	animation,
	// 404 des sprites optionnels et du modele = mode degrade attendu (spec 14).
	unexpectedErrors,
	expectedErrors: errors.filter(
		(message) => !unexpectedErrors.includes(message),
	),
	conclusion:
		display.fps >= 50 &&
		interactions.pauseWorks &&
		interactions.speedWorks &&
		animationOk &&
		unexpectedErrors.length === 0
			? "conforme"
			: "non conforme",
};
writeFileSync(
	join(projectRoot, "reports", "pixi-verification.json"),
	JSON.stringify(report, null, 2) + "\n",
);
console.log(JSON.stringify(display));
console.log(JSON.stringify(interactions));
console.log("Animation :", JSON.stringify(animation));
console.log("Erreurs console :", errors.length ? errors : "aucune");
console.log("Conclusion :", report.conclusion);
await browser.close();
server.close();
process.exitCode = report.conclusion === "conforme" ? 0 : 1;
