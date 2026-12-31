#!/usr/bin/env node
/** Verification du commutateur Simulation <-> Tactique. */
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(here, "..", "..", "..");
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json" };
const server = createServer((request, response) => {
	const path = normalize(decodeURIComponent(new URL(request.url, "http://x").pathname)).replace(/^\/+/, "");
	const file = join(projectRoot, path);
	if (!file.startsWith(projectRoot) || !existsSync(file) || statSync(file).isDirectory()) { response.writeHead(404); response.end(); return; }
	response.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" });
	response.end(readFileSync(file));
});
await new Promise((resolve) => server.listen(0, resolve));
const port = server.address().port;
const browser = await chromium.launch({ headless: true, args: ["--use-angle=metal"] });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on("pageerror", (error) => errors.push(String(error).slice(0, 200)));
await page.goto(`http://127.0.0.1:${port}/render/pixi/demo/tactique.html`, { waitUntil: "load" });
await page.waitForTimeout(1500);

const results = [];
const check = (name, ok, detail = "") => {
	results.push({ name, ok });
	console.log(`${ok ? "✅" : "❌"} ${name}${detail ? " — " + detail : ""}`);
};

// Vue tactique par defaut
const tacticalDefault = await page.evaluate(() => !document.body.classList.contains("simulation-mode"));
check("La vue tactique est active par défaut", tacticalDefault);

// Bascule vers Simulation
await page.click("#switch-simulation");
await page.waitForTimeout(2500);
const simVisible = await page.evaluate(() => document.body.classList.contains("simulation-mode") && getComputedStyle(document.getElementById("simulation-pane")).display === "block");
const simText = await page.evaluate(() => document.getElementById("sim-status")?.textContent ?? "");
check("Bascule vers Simulation", simVisible && simText.includes("Période"), simText.slice(0, 50));
await page.screenshot({ path: join(projectRoot, "reports", "screenshots", "12-commutateur-simulation.png") });

// Retour Tactique
await page.click("#switch-tactique");
await page.waitForTimeout(600);
const backTactical = await page.evaluate(() => !document.body.classList.contains("simulation-mode") && getComputedStyle(document.getElementById("court")).display !== "none");
const tacticalAlive = await page.evaluate(() => Boolean(window.__zengm2dEngine) && Boolean(window.__zengm2dEngine.view));
check("Retour à la vue tactique intacte", backTactical && tacticalAlive);
await page.screenshot({ path: join(projectRoot, "reports", "screenshots", "13-commutateur-tactique.png") });

// Re-bascule (le simulateur se recree proprement)
await page.click("#switch-simulation");
await page.waitForTimeout(2000);
const simAgain = await page.evaluate(() => document.getElementById("sim-status")?.textContent ?? "");
check("Re-bascule Simulation (moteur recréé)", simAgain.includes("Période"), simAgain.slice(0, 50));

const report = {
	schema: "zengm2d.switch-verification.v1",
	generatedAt: new Date().toISOString(),
	results,
	errors: errors.slice(0, 5),
	conclusion: results.every((r) => r.ok) && errors.length === 0 ? "conforme" : "non conforme",
};
writeFileSync(join(projectRoot, "reports", "switch-verification.json"), JSON.stringify(report, null, 2) + "\n");
console.log("Conclusion :", report.conclusion);
await browser.close(); server.close();
process.exitCode = report.conclusion === "conforme" ? 0 : 1;
