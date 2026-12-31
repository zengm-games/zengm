import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/**
 * Runs the Tailwind CLI (@tailwindcss/cli) on public/css/tailwind.src.css and
 * returns the raw generated CSS. The CLI is the only public/stable interface
 * of Tailwind v4, so we spawn it instead of using internal APIs.
 */
export const buildTailwindCssRaw = async (signal?: AbortSignal) => {
	// Temp file in the OS tmpdir, not build/gen, so it never gets deployed
	const outFile = path.join(os.tmpdir(), `zengm-tailwind-${process.pid}.css`);
	try {
		await execFileAsync(
			process.execPath,
			[
				path.join("node_modules", "@tailwindcss", "cli", "dist", "index.mjs"),
				"-i",
				path.join("public", "css", "tailwind.src.css"),
				"-o",
				outFile,
			],
			{ signal },
		);
	} catch (error) {
		// Aborted builds are not errors, the caller checks signal.aborted
		if (signal?.aborted) {
			return "";
		}
		throw error;
	}
	if (signal?.aborted) {
		return "";
	}

	return fs.readFile(outFile, "utf8");
};

/**
 * Extracts the contents of a top-level `@layer name { ... }` block, with
 * balanced brace matching. Returns undefined if the block is not found.
 */
const extractLayerBlock = (css: string, name: string) => {
	const start = css.indexOf(`@layer ${name} {`);
	if (start === -1) {
		return undefined;
	}

	const contentStart = start + `@layer ${name} {`.length;
	let depth = 1;
	for (let i = contentStart; i < css.length; i++) {
		if (css[i] === "{") {
			depth += 1;
		} else if (css[i] === "}") {
			depth -= 1;
			if (depth === 0) {
				return {
					before: css.slice(0, start),
					content: css.slice(contentStart, i),
					after: css.slice(i + 1),
				};
			}
		}
	}

	throw new Error(`Unbalanced braces in @layer ${name} block`);
};

/**
 * Adapts the raw Tailwind output for coexistence with Bootstrap:
 *
 * 1. The preflight (@layer base) is removed - Bootstrap's reboot stays the
 *    base stylesheet.
 * 2. Utilities are unwrapped out of @layer utilities. Bootstrap is not
 *    layered, and unlayered styles always beat layered ones, so utilities
 *    that stay in a layer would lose against every Bootstrap rule targeting
 *    the same element. Unlayered, they win via source order (Tailwind is
 *    loaded after the theme CSS).
 * 3. The layer order declaration for removed layers is dropped.
 */
export const postProcessTailwindCss = (css: string) => {
	// Drop the preflight layer entirely
	let output = css;
	const base = extractLayerBlock(output, "base");
	if (base) {
		output = `${base.before}${base.after}`;
	}

	// Unwrap the utilities layer
	const utilities = extractLayerBlock(output, "utilities");
	if (!utilities) {
		throw new Error("Tailwind output has no @layer utilities block");
	}
	output = `${utilities.before}${utilities.content}${utilities.after}`;

	// Drop the now-stale layer order declaration, if any
	output = output.replace(
		/@layer theme, base, components, utilities;\s*\n?/,
		"",
	);

	return output.trim();
};
