import { chromium } from "playwright";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const files = [
	["t1-controle.html", "t1-controle.png"],
	["t2-commande.html", "t2-commande.png"],
	["t3-broadcast.html", "t3-broadcast.png"],
];
const browser = await chromium.launch();
const page = await browser.newPage({
	viewport: { width: 1440, height: 900 },
	deviceScaleFactor: 2,
});
for (const [file, out] of files) {
	await page.goto("file://" + path.join(here, file));
	await page.evaluate(() => document.fonts.ready);
	await page.waitForTimeout(300);
	const info = await page.evaluate(() => {
		const tb = document.querySelector(".tb");
		const r = tb.getBoundingClientRect();
		const items = [...tb.children].map((el) =>
			Math.round(el.getBoundingClientRect().width),
		);
		return { h: Math.round(r.height), sw: tb.scrollWidth, items };
	});
	await page.screenshot({ path: path.join(here, out) });
	await page.screenshot({
		path: path.join(here, out.replace(".png", "-strip.png")),
		clip: { x: 0, y: 0, width: 1440, height: 90 },
	});
	console.log(file, JSON.stringify(info));
}
await browser.close();
