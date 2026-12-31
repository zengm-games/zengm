import { chromium } from "playwright";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const url = "file://" + path.join(here, "index.html");
const browser = await chromium.launch();

for (const theme of ["dark", "light"]) {
	const page = await browser.newPage({
		viewport: { width: 1440, height: 900 },
		deviceScaleFactor: 2,
	});
	await page.goto(`${url}?theme=${theme}`);
	await page.evaluate(() => document.fonts.ready);
	await page.waitForTimeout(300);
	const info = await page.evaluate(() => ({
		scrollW: document.documentElement.scrollWidth,
		clientW: document.documentElement.clientWidth,
		scrollH: document.documentElement.scrollHeight,
		fonts: ["Barlow Condensed", "Sora", "JetBrains Mono"].map((f) =>
			document.fonts.check(`16px "${f}"`),
		),
	}));
	await page.screenshot({ path: path.join(here, `ds-${theme}-top.png`) });
	await page.screenshot({
		path: path.join(here, `ds-${theme}-full.png`),
		fullPage: true,
	});
	console.log(theme, JSON.stringify(info));
	await page.close();
}
await browser.close();
