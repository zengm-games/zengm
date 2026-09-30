import { Buffer } from "node:buffer";
import path from "node:path";
import fs from "node:fs/promises";
import { promisify } from "node:util";
import browserslist from "browserslist";
import { browserslistToTargets, transform } from "lightningcss";
import { PurgeCSS } from "purgecss";
import { render } from "sass-embedded";
import { fileHash } from "./fileHash.ts";
import { type ReplaceInfo } from "./replace.ts";
import { buildTailwindCssRaw, postProcessTailwindCss } from "./tailwindCss.ts";

export const buildCss = async (
	watch: boolean = false,
	signal?: AbortSignal,
) => {
	const filenames = ["light", "dark"];
	const rawCss = await Promise.all(
		filenames.map(async (filename) => {
			// sass-embedded is faster async, while sass is faster sync (but still slower than sass-embedded)
			const sassResult = await promisify(render)({
				file: `public/css/${filename}.scss`,
			});
			return sassResult!.css.toString();
		}),
	);
	if (signal?.aborted) {
		return;
	}

	// Tailwind utilities for the Bootstrap -> Tailwind migration, see
	// MIGRATION-TAILWIND.md at the root of the repo. The Tailwind output only
	// contains classes that are actually used, so it skips PurgeCSS, but it
	// goes through the same lightningcss minification step.
	const tailwindRaw = await buildTailwindCssRaw(signal);
	if (signal?.aborted) {
		return;
	}
	const tailwindCss = postProcessTailwindCss(tailwindRaw);

	const purgeCssResults = watch
		? []
		: await new PurgeCSS().purge({
				content: ["build/gen/*.js"],
				css: rawCss.map((raw) => ({ raw })),
				safelist: {
					standard: [/^qc-cmp2-persistent-link$/],
					greedy: [
						// react-bootstrap stuff
						/^modal/,
						/^navbar/,
						/^popover/,
						/^tooltip/,
						/^bs-tooltip/,

						// For align="end" in react-bootstrap
						/^dropdown-menu-end$/,

						// flag-icons
						/^fi$/,
						/^fi-/,

						/^dark-select/,
						/^bar-graph/,
						/^watch-active/,
						/^dashboard-top-link-other/,
					],
				},
			});
	if (signal?.aborted) {
		return;
	}

	const replaces: ReplaceInfo[] | undefined = watch ? undefined : [];

	const targets = browserslistToTargets(
		browserslist(undefined, {
			config: path.join(import.meta.dirname, "../../.browserslistrc"),
		}),
	);

	const writeOutput = async (filename: string, css: string) => {
		let output;
		if (!watch) {
			const { code } = transform({
				filename: `${filename}.css`,
				code: Buffer.from(css),
				minify: true,
				sourceMap: false,
				targets,
			});

			output = code.toString();
		} else {
			output = css;
		}

		let outFilename;
		if (watch) {
			outFilename = `build/gen/${filename}.css`;
		} else {
			const hash = fileHash(output);
			outFilename = `build/gen/${filename}-${hash}.css`;

			replaces!.push({
				searchValue: `CSS_HASH_${filename.toUpperCase()}`,
				replaceValue: hash,
			});
		}

		await fs.writeFile(outFilename, output, { signal });
	};

	for (const [i, filename] of filenames.entries()) {
		let output;
		if (!watch) {
			// https://zengm.com/blog/2022/07/investigating-a-tricky-performance-bug/
			const DANGER_CSS = ".input-group.has-validation";
			if (!rawCss[i]!.includes(DANGER_CSS)) {
				throw new Error(
					`rawCss no longer contains ${DANGER_CSS} - same problem might exist with another name?`,
				);
			}

			output = purgeCssResults[i]!.css;
		} else {
			output = rawCss[i]!;
		}

		await writeOutput(filename, output);
		if (signal?.aborted) {
			return;
		}
	}

	await writeOutput("tailwind", tailwindCss);
	if (signal?.aborted) {
		return;
	}

	return replaces;
};
