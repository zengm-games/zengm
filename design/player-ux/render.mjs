import { chromium } from "playwright";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const files = [
	"ux1-cockpit.html",
	"ux2-dossier.html",
	"ux3-card-lab.html",
].filter((f) => (process.argv[2] ? f.includes(process.argv[2]) : true));
const browser = await chromium.launch();
const page = await browser.newPage({
	viewport: { width: 1440, height: 900 },
	deviceScaleFactor: 2,
});
for (const file of files) {
	await page.goto("file://" + path.join(here, file));
	await page.evaluate(() => document.fonts.ready);
	await page.waitForTimeout(300);
	const info = await page.evaluate(() => ({
		sw: document.documentElement.scrollWidth,
		sh: document.documentElement.scrollHeight,
		main: (() => {
			const el = document.querySelector(".app-main");
			const r = el.getBoundingClientRect();
			const last =
				el.lastElementChild?.lastElementChild?.getBoundingClientRect?.();
			return [Math.round(r.height), last ? Math.round(last.bottom) : null];
		})(),
	}));
	await page.screenshot({
		path: path.join(here, file.replace(".html", ".png")),
	});
	console.log(file, JSON.stringify(info));
}
await browser.close();
