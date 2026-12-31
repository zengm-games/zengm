// Extrait les @font-face latin + latin-ext de Barlow Condensed, Sora et
// JetBrains Mono, copie les woff2 dans public/fonts/salle-controle/ et génère :
//  - public/css/salle-controle-fonts.css (URLs absolues, importé par Tailwind)
//  - design/salle-controle/fonts.css (URLs relatives pour la page design system)
import { readFile, writeFile, copyFile, mkdir } from "node:fs/promises";
import path from "node:path";

const srcCss = await readFile("design/previews/fonts/fonts.css", "utf8");
const srcDir = "design/previews/fonts";
const outFonts = "public/fonts/salle-controle";
const keepFamilies = ["Barlow+Condensed:", "Sora:", "JetBrains+Mono:"];

const sections = srcCss.split(/^\/\* ===== (.+?) ===== \*\/\s*$/m).slice(1);
let prodCss =
	"/* Fontes DA « Salle de contrôle » — licence OFL (Google Fonts), auto-hébergées. */\n\n";
let localCss = "/* Fontes DA « Salle de contrôle » — chemins relatifs. */\n\n";
const copied = new Set();

for (let i = 0; i < sections.length; i += 2) {
	const family = sections[i];
	const body = sections[i + 1];
	if (!keepFamilies.some((f) => family.startsWith(f))) continue;
	const parts = body.split(/^\/\* (.+?) \*\/\s*$/m);
	for (let j = 1; j < parts.length; j += 2) {
		const subset = parts[j].trim();
		const block = parts[j + 1];
		if (subset !== "latin" && subset !== "latin-ext") continue;
		const urlMatch = block.match(/url\(\.\/([a-f0-9]+\.woff2)\)/);
		if (!urlMatch) continue;
		const file = urlMatch[1];
		if (!copied.has(file)) {
			await mkdir(outFonts, { recursive: true });
			await copyFile(path.join(srcDir, file), path.join(outFonts, file));
			copied.add(file);
		}
		const label = family.replace(/:$/, "").replace(/\+/g, " ");
		prodCss +=
			`/* ${label} · ${subset} */` +
			block
				.replace(urlMatch[0], `url(/fonts/salle-controle/${file})`)
				.trimEnd() +
			"\n\n";
		localCss +=
			`/* ${label} · ${subset} */` +
			block
				.replace(urlMatch[0], `url(../../public/fonts/salle-controle/${file})`)
				.trimEnd() +
			"\n\n";
	}
}

await writeFile("public/css/salle-controle-fonts.css", prodCss);
await writeFile("design/salle-controle/fonts.css", localCss);
console.log(`${copied.size} fichiers woff2 copiés dans ${outFonts}`);
