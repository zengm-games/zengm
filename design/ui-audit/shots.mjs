import { chromium } from "playwright";
import path from "node:path";

const scheme = process.argv[2] ?? "dark";
const prefix = process.argv[3] ?? "before";
const only = process.argv[4];
const base = "http://localhost:3000";
const routes = [
	["/", "landing"],
	["/new_league/random", "newleague"],
	["/l/1", "dashboard"],
	["/l/1/roster", "roster"],
	["/l/1/standings", "standings"],
	["/l/1/schedule", "schedule"],
	["/l/1/finances", "finances"],
	["/l/1/trade", "trade"],
	["/l/1/draft", "draft"],
	["/l/1/player_stats", "player_stats"],
	["/l/1/league_finances", "league_finances"],
	["/l/1/news", "news"],
	["/settings", "settings"],
].filter(([route]) => !only || route.includes(only));

const browser = await chromium.launch();
const ctx = await browser.newContext({
	viewport: { width: 1440, height: 900 },
	colorScheme: scheme,
	storageState: "/tmp/zengm-state.json",
});
const page = await ctx.newPage();
page.on("console", (m) => {
	if (m.type() === "error") console.log("ERR", m.text().slice(0, 140));
});
for (const [route, name] of routes) {
	await page.goto(base + route, {
		waitUntil: "domcontentloaded",
		timeout: 30000,
	});
	await page.waitForTimeout(1600);
	const info = await page.evaluate(() => ({
		url: location.pathname,
		h1: document.querySelector("h1")?.textContent?.trim().slice(0, 60),
		w: document.documentElement.scrollWidth,
	}));
	console.log(name, JSON.stringify(info));
	await page.screenshot({
		path: path.join("design/ui-audit", `${prefix}-${scheme}-${name}.png`),
	});
}
await browser.close();
