import { chromium } from "playwright";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const shots = path.join(here, "shots");
const only = process.argv[2];

const pages = [
	["broadcast.html", "A-broadcast.png"],
	["banc.html", "B-banc.png"],
	["banc-sombre.html", "B-banc-sombre.png"],
	["arene.html", "C-arene.png"],
	["index.html", "0-index.png"],
].filter(([src]) => !only || src.includes(only));

const browser = await chromium.launch();
const page = await browser.newPage({
	viewport: { width: 1440, height: 900 },
	deviceScaleFactor: 2,
});
const errors = [];
page.on("console", (m) => {
	if (m.type() === "error") errors.push(m.text());
});
page.on("pageerror", (e) => errors.push(String(e)));

for (const [src, out] of pages) {
	await page.goto("http://127.0.0.1:8091/v2/" + src, {
		waitUntil: "networkidle",
	});
	await page.evaluate(() => document.fonts.ready);
	await page.waitForTimeout(900);
	const overflow = await page.evaluate(() => ({
		scrollW: document.documentElement.scrollWidth,
		clientW: document.documentElement.clientWidth,
		scrollH: document.documentElement.scrollHeight,
		clientH: document.documentElement.clientHeight,
	}));
	await page.screenshot({ path: path.join(shots, out) });
	console.log(out, JSON.stringify(overflow));
}
if (errors.length) console.log("CONSOLE ERRORS:", errors);
await browser.close();
