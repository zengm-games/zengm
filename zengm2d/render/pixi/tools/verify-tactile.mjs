#!/usr/bin/env node
/** Verification tactile : evenements pointer type touch (tablette). */
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, devices } from "playwright";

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
const browser = await chromium.launch({ headless: true });
const iPad = devices["iPad Pro 11"];
const context = await browser.newContext({ ...iPad, locale: "fr-FR" });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(String(error).slice(0, 200)));
await page.goto(`http://127.0.0.1:${port}/render/pixi/demo/tactique.html`, { waitUntil: "load" });
await page.waitForTimeout(1500);
const box = await page.locator("#court").boundingBox();
// Drag tactile d'un pion (hasTouch activé par le device)
await page.touchscreen.tap(box.x + 340, box.y + 520);
const pion = { x: box.x + 340, y: box.y + 520 };
// Glisser via pointer events avec le doigt
await page.evaluate(({ x, y }) => {
	const canvas = document.getElementById("court");
	canvas.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 7, pointerType: "touch", clientX: x, clientY: y, isPrimary: true, bubbles: true }));
}, pion);
await page.evaluate(({ x, y }) => {
	const canvas = document.getElementById("court");
	canvas.dispatchEvent(new PointerEvent("pointermove", { pointerId: 7, pointerType: "touch", clientX: x + 140, clientY: y - 40, isPrimary: true, bubbles: true }));
}, pion);
await page.evaluate(({ x, y }) => {
	const canvas = document.getElementById("court");
	canvas.dispatchEvent(new PointerEvent("pointerup", { pointerId: 7, pointerType: "touch", clientX: x + 140, clientY: y - 40, isPrimary: true, bubbles: true }));
}, pion);
await page.waitForTimeout(300);
const status = await page.evaluate(() => document.getElementById("tactic-status")?.textContent ?? "");
const dragOk = status.includes("Position mise à jour");
// Dessin tactile : fleche passe
await page.tap('[data-tool="fleche-passe"]');
await page.evaluate(({ x, y }) => {
	const canvas = document.getElementById("court");
	canvas.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 8, pointerType: "touch", clientX: x, clientY: y, isPrimary: true, bubbles: true }));
	canvas.dispatchEvent(new PointerEvent("pointermove", { pointerId: 8, pointerType: "touch", clientX: x + 180, clientY: y - 60, isPrimary: true, bubbles: true }));
	canvas.dispatchEvent(new PointerEvent("pointerup", { pointerId: 8, pointerType: "touch", clientX: x + 180, clientY: y - 60, isPrimary: true, bubbles: true }));
}, { x: box.x + 300, y: box.y + 700 });
await page.waitForTimeout(200);
const drawStatus = await page.evaluate(() => document.getElementById("tactic-status")?.textContent ?? "");
const drawOk = drawStatus.includes("Élément ajouté");
await page.screenshot({ path: join(projectRoot, "reports", "screenshots", "11-tactique-tablette.png") });
const report = {
	schema: "zengm2d.tactile-verification.v1",
	generatedAt: new Date().toISOString(),
	device: "iPad Pro 11 (emulation, hasTouch)",
	tests: { dragPionTactile: dragOk, dessinTactile: drawOk, errors: errors.length },
	conclusion: dragOk && drawOk && errors.length === 0 ? "conforme" : "non conforme",
};
writeFileSync(join(projectRoot, "reports", "tactile-verification.json"), JSON.stringify(report, null, 2) + "\n");
console.log(`Drag tactile : ${dragOk ? "OK" : "ECHEC"} | Dessin tactile : ${drawOk ? "OK" : "ECHEC"} | erreurs: ${errors.length}`);
console.log("Conclusion :", report.conclusion);
await browser.close(); server.close();
process.exitCode = report.conclusion === "conforme" ? 0 : 1;
