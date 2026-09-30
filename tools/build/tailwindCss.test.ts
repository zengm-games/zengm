import { describe, expect, it } from "vitest";
import { postProcessTailwindCss } from "./tailwindCss.ts";

const sample = String.raw`/*! tailwindcss v4.3.3 | MIT License | https://tailwindcss.com */
@layer properties;
@layer theme, base, components, utilities;
@layer theme {
  :root, :host {
    --tw-color-red-600: oklch(57.7% 0.245 27.325);
  }
}
@layer base {
  *, ::after, ::before, ::backdrop {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }
  html, :host {
    line-height: 1.5;
  }
}
@layer utilities {
  .tw\:text-red-600 {
    color: var(--tw-color-red-600);
  }
  .tw\:dark\:text-red-400:where(.dark, .dark *) {
    color: var(--tw-color-red-400);
  }
}
@layer properties {
  @property --tw-color-red-600 {
    syntax: "*";
    inherits: false;
  }
}
`;

describe("postProcessTailwindCss", () => {
	it("removes the preflight layer", () => {
		const output = postProcessTailwindCss(sample);
		expect(output).not.toContain("@layer base");
		expect(output).not.toContain("box-sizing: border-box");
	});

	it("unwraps utilities out of @layer utilities", () => {
		const output = postProcessTailwindCss(sample);
		expect(output).not.toContain("@layer utilities {");
		expect(output).toContain(String.raw`.tw\:text-red-600`);
		expect(output).toContain("color: var(--tw-color-red-600)");
	});

	it("keeps the theme layer and CSS variables", () => {
		const output = postProcessTailwindCss(sample);
		expect(output).toContain("@layer theme");
		expect(output).toContain("--tw-color-red-600");
	});

	it("keeps @layer properties (used for @property declarations)", () => {
		const output = postProcessTailwindCss(sample);
		expect(output).toContain("@layer properties");
		expect(output).toContain("@property");
	});

	it("drops the stale layer order declaration", () => {
		const output = postProcessTailwindCss(sample);
		expect(output).not.toContain("@layer theme, base, components, utilities;");
	});

	it("throws if the utilities layer is missing", () => {
		expect(() => postProcessTailwindCss("@layer theme {\n:root {}\n}")).toThrow(
			"no @layer utilities block",
		);
	});
});
