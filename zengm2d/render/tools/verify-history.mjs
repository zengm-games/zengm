#!/usr/bin/env node
/** Verification de l'ecran d'historique : journal, selection, relecture. */
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(here, "..", "..");
mkdirSync(join(projectRoot, "reports", "screenshots"), { recursive: true });
const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css" };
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
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", (error) => errors.push(String(error)));
await page.goto(`http://127.0.0.1:${port}/render/demo/history.html`, { waitUntil: "load" });
await page.waitForFunction(() => window.zengm2dHistory && window.zengm2dHistory.entries.length > 0, null, { timeout: 15000 });
const journal = await page.evaluate(() => ({ count: window.zengm2dHistory.entries.length, first: window.zengm2dHistory.entries[0] }));
await page.click("#journal tbody tr:first-child");
await page.waitForFunction(() => window.zengm2dHistory.current !== null, null, { timeout: 15000 });
await page.waitForTimeout(1500);
const replay = await page.evaluate(() => {
	const snapshot = window.zengm2dHistory.renderer.snapshot();
	return {
		tick: snapshot.tick,
		score: snapshot.score,
		players: snapshot.players,
		fps: snapshot.perf.fps,
		playing: snapshot.playing,
		period: snapshot.period,
	};
});
// Pause puis retour arriere : la lecture doit se figer puis reprendre a zero.
await page.click("#btn-pause");
const pausedTick = await page.evaluate(() => window.zengm2dHistory.renderer.snapshot().tickCursor);
await page.waitForTimeout(300);
const stillPaused = await page.evaluate(() => window.zengm2dHistory.renderer.snapshot().tickCursor);
await page.click("#btn-restart");
const restarted = await page.evaluate(() => window.zengm2dHistory.renderer.snapshot().tickCursor);
await page.screenshot({ path: join(projectRoot, "reports", "screenshots", "06-historique-relecture.png") });
const report = {
	schema: "zengm2d.history-verification.v1",
	generatedAt: new Date().toISOString(),
	journal: { count: journal.count, firstMatchId: journal.first.matchId, firstScore: journal.first.score },
	replay: { ...replay, pausedTick, stillPaused, restarted, pauseWorks: stillPaused === pausedTick, restartWorks: restarted < replay.tick },
	errors,
	conclusion: journal.count > 0 && replay.players === 10 && replay.tick > 0 && stillPaused === pausedTick && errors.length === 0 ? "conforme" : "non conforme",
};
writeFileSync(join(projectRoot, "reports", "history-verification.json"), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report.journal));
console.log(JSON.stringify(report.replay));
console.log("Conclusion :", report.conclusion);
await browser.close();
server.close();
process.exitCode = report.conclusion === "conforme" ? 0 : 1;
