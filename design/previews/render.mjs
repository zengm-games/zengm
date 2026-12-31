import { chromium } from "playwright";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const shots = path.join(here, "shots");
const filter = process.argv[2];

const targets = [
	["front-office/index.html", "A-front-office.png"],
	["salle-controle/index.html", "B-salle-controle.png"],
	["slam/index.html", "C-slam.png"],
].filter(([src]) => !filter || src.includes(filter));

const browser = await chromium.launch();
const page = await browser.newPage({
	viewport: { width: 1440, height: 900 },
	deviceScaleFactor: 2,
});

for (const [src, out] of targets) {
	const file = path.join(here, src);
	if (!existsSync(file)) continue;
	await page.goto("file://" + file);
	await page.evaluate(() => document.fonts.ready);
	await page.waitForTimeout(350);
	const overflow = await page.evaluate(() => ({
		scrollW: document.documentElement.scrollWidth,
		clientW: document.documentElement.clientWidth,
		scrollH: document.documentElement.scrollHeight,
		clientH: document.documentElement.clientHeight,
	}));
	await page.screenshot({ path: path.join(shots, out) });
	console.log(out, JSON.stringify(overflow));
}

await browser.close();
