#!/usr/bin/env node
/** Verification du moteur PixiJS : chargement, fps, console, capture. */
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = dirname(fileURLToPath(import.meta.url));
const renderRoot = join(here, "..", "..");
const projectRoot = join(renderRoot, "..");
mkdirSync(join(projectRoot, "reports", "screenshots"), { recursive: true });
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json" };
const server = createServer((request, response) => {
	const path = normalize(decodeURIComponent(new URL(request.url, "http://x").pathname)).replace(/^\/+/, "");
	const file = join(projectRoot, path);
	if (!file.startsWith(projectRoot) || !existsSync(file) || statSync(file).isDirectory()) {
		response.writeHead(404);
		response.end();
		return;
	}
	response.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" });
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
await page.goto(`http://127.0.0.1:${port}/render/pixi/demo/index.html`, { waitUntil: "load" });
console.log("Mode GPU :", useGpu ? "angle/metal" : "software (defaut headless)");
await page.waitForFunction(() => window.zengm2dPixi?.ready === true, null, { timeout: 20000 });
await page.waitForTimeout(2500);
const display = await page.evaluate(async () => {
	const deltas = [];
	let last = performance.now();
	const start = last;
	await new Promise((resolve) => {
		const tick = (now) => {
			deltas.push(now - last);
			last = now;
			if (now - start > 2000) { resolve(); return; }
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
await page.screenshot({ path: join(projectRoot, "reports", "screenshots", "07-pixi-render-1920x1080.png") });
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
	return { paused, stillPaused, pauseWorks: stillPaused === paused, speedWorks: after > stillPaused };
});
	const expected404 = /sprites\/|weights\.json|404/;
	const unexpectedErrors = errors.filter((message) => !expected404.test(message) || !/404/.test(message));
const report = {
	schema: "zengm2d.pixi-verification.v1",
	generatedAt: new Date().toISOString(),
	browser: await browser.version(),
	display,
	interactions,
	// 404 des sprites optionnels et du modele = mode degrade attendu (spec 14).
	unexpectedErrors,
	expectedErrors: errors.filter((message) => !unexpectedErrors.includes(message)),
	conclusion: display.fps >= 50 && interactions.pauseWorks && interactions.speedWorks && unexpectedErrors.length === 0 ? "conforme" : "non conforme",
};
writeFileSync(join(projectRoot, "reports", "pixi-verification.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(display));
console.log(JSON.stringify(interactions));
console.log("Erreurs console :", errors.length ? errors : "aucune");
console.log("Conclusion :", report.conclusion);
await browser.close();
server.close();
process.exitCode = report.conclusion === "conforme" ? 0 : 1;
