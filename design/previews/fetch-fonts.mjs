import { writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";

const UA =
	"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const families = [
	"Fraunces:ital,opsz,wght@0,9..144,400..900;1,9..144,400..900",
	"Public+Sans:wght@400..800",
	"IBM+Plex+Mono:wght@400;500;600",
	"Barlow+Condensed:wght@400;500;600;700;800;900",
	"Sora:wght@400..700",
	"JetBrains+Mono:wght@400;500;600;700",
	"Anton",
	"Space+Grotesk:wght@400..700",
	"Space+Mono:wght@400;700",
];
const outDir = path.resolve(process.argv[2] ?? "design/previews/fonts");
let combined = "";
for (const fam of families) {
	const url = `https://fonts.googleapis.com/css2?family=${fam}&display=swap`;
	const res = await fetch(url, { headers: { "User-Agent": UA } });
	if (!res.ok) throw new Error(`CSS ${fam}: ${res.status}`);
	let css = await res.text();
	const urls = [
		...new Set(
			[...css.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)].map(
				(m) => m[1],
			),
		),
	];
	for (const u of urls) {
		const name =
			createHash("sha1").update(u).digest("hex").slice(0, 16) + ".woff2";
		const buf = Buffer.from(
			await (await fetch(u, { headers: { "User-Agent": UA } })).arrayBuffer(),
		);
		await writeFile(path.join(outDir, name), buf);
		css = css.replaceAll(u, `./${name}`);
	}
	combined += `/* ===== ${fam} ===== */\n${css}\n`;
	console.log(fam, "->", urls.length, "files");
}
await writeFile(path.join(outDir, "fonts.css"), combined);
console.log("done");
