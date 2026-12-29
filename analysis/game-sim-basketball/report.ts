import { CHARTS_CSS, CHARTS_SCRIPT, drawCharts } from "./charts.ts";
import {
	escape,
	format,
	getKey,
	type Column,
	type Row,
	type SavedRun,
	type Section,
	type SectionGroup,
} from "./section.ts";

const formatRange = (row: Row) => {
	return row.range
		? row.range.map((value) => format(value, row)).join(" to ")
		: "";
};

// Everything the chart and summary need to know about a row
const getInfo = (section: Section, row: Row, before?: SavedRun) => {
	const get = (role: Column["role"], run?: SavedRun) => {
		const i = section.columns.findIndex((column) => column.role === role);
		if (i >= 0) {
			return run
				? run.values[getKey(section, row.label, section.columns[i]!)]
				: row.values[i];
		}
	};

	const now = get("now");
	const target = get("target");
	const se = get("se");
	const old = before ? get("now", before) : undefined;
	const oldSe = before ? get("se", before) : undefined;

	const isInRange = (value: number | undefined) =>
		row.range !== undefined &&
		value !== undefined &&
		value >= row.range[0] &&
		value <= row.range[1];

	// Did it get closer to the NBA by more than you'd expect from luck?
	let change: "closer" | "further" | undefined;
	if (
		section.chart === "range" &&
		now !== undefined &&
		old !== undefined &&
		target !== undefined &&
		se !== undefined &&
		oldSe !== undefined &&
		!(isInRange(now) && isInRange(old))
	) {
		const improvement = Math.abs(old - target) - Math.abs(now - target);
		if (Math.abs(improvement) > 2 * Math.hypot(se, oldSe)) {
			change = improvement > 0 ? "closer" : "further";
		}
	}

	return {
		change,
		inRange: isInRange(now),
		now,
		old,
		oldInRange: isInRange(old),
		sd: get("sd"),
		se,
		target,
	};
};

// No line break in ranges like 23-26
const escapeLabel = (text: string) =>
	escape(text).replaceAll(/(?<=\d)-(?=\d)/g, "-\u2060");

const CHART_WIDTH = 160;
const CHART_HEIGHT = 24;
const CHART_PADDING = 8;

const drawChart = (section: Section, row: Row, before?: SavedRun) => {
	const { now, old, sd, se, target } = getInfo(section, row, before);
	if (now === undefined || (section.chart === "range" && !row.range)) {
		return "";
	}

	let domain: [number, number];
	if (section.chart === "range") {
		// The NBA range is always in the same place, taking up a fifth of the chart
		const [low, high] = row.range!;
		domain = [low - 2 * (high - low), high + 2 * (high - low)];
	} else if (section.domain) {
		domain = section.domain;
	} else {
		const values = section.rows.flatMap((other) => {
			const info = getInfo(section, other, before);
			return [info.now, info.old, info.target].filter(
				(value) => value !== undefined,
			);
		});
		domain = [Math.min(0, ...values), Math.max(0, ...values)];
	}

	const scale = (value: number) => {
		const fraction = (value - domain[0]) / (domain[1] - domain[0]);
		const x =
			CHART_PADDING +
			Math.min(1, Math.max(0, fraction)) * (CHART_WIDTH - 2 * CHART_PADDING);
		return Number(x.toFixed(1));
	};
	const y = CHART_HEIGHT / 2;

	const drawBand = (low: number, high: number, className: string) =>
		`<rect class="${className}" x="${scale(low)}" y="${y - 7}" width="${(scale(high) - scale(low)).toFixed(1)}" height="14" rx="2"/>`;
	const drawLine = (x1: number, x2: number, className: string) =>
		`<line class="${className}" x1="${x1}" x2="${x2}" y1="${y}" y2="${y}"/>`;
	const drawTick = (value: number, className: string) =>
		`<line class="${className}" x1="${scale(value)}" x2="${scale(value)}" y1="${y - 7}" y2="${y + 7}"/>`;
	const drawMark = (value: number, className: string) => {
		const x = scale(value);

		// Arrow for values that don't fit
		if (value < domain[0]) {
			return `<path class="${className}" d="M${x - 6} ${y}l9 -5.5v11z"/>`;
		}
		if (value > domain[1]) {
			return `<path class="${className}" d="M${x + 6} ${y}l-9 -5.5v11z"/>`;
		}
		return `<circle class="${className}" cx="${x}" cy="${y}" r="4.5"/>`;
	};

	const parts = [drawLine(CHART_PADDING, CHART_WIDTH - CHART_PADDING, "axis")];
	if (section.chart === "range") {
		parts.push(drawBand(...row.range!, "band"));
	} else if (section.chart === "axis" && domain[0] < 0) {
		parts.push(drawTick(0, "zero"));
	} else if (section.chart === "distribution") {
		parts.push(drawTick(50, "zero"));
	}
	if (sd !== undefined) {
		parts.push(drawBand(now - sd, now + sd, "sd"));
	}
	if (target !== undefined) {
		parts.push(drawTick(target, "target"));
	}
	if (se !== undefined && section.chart === "axis") {
		parts.push(drawLine(scale(now - 2 * se), scale(now + 2 * se), "se"));
	}
	if (old !== undefined) {
		parts.push(
			drawLine(scale(old), scale(now), "change"),
			drawMark(old, "old"),
		);
	}
	parts.push(drawMark(now, "now"));

	const targetColumn = section.columns.find(
		(column) => column.role === "target",
	);
	const title = [
		row.label,
		old === undefined ? undefined : `Before: ${format(old, row)}`,
		`Now: ${format(now, row)}`,
		target === undefined
			? undefined
			: `${targetColumn!.title}: ${format(target, row)}`,
		row.range ? `NBA range: ${formatRange(row)}` : undefined,
	].filter((line) => line !== undefined);

	return `<svg viewBox="0 0 ${CHART_WIDTH} ${CHART_HEIGHT}" width="${CHART_WIDTH}" height="${CHART_HEIGHT}" aria-hidden="true"><title>${escape(title.join("\n"))}</title><rect width="100%" height="100%" fill="transparent"/>${parts.join("")}</svg>`;
};

const LEGEND_MARKS = {
	now: '<circle class="now" cx="8" cy="8" r="4.5"/>',
	old: '<circle class="old" cx="8" cy="8" r="4.5"/>',
	target: '<line class="target" x1="8" x2="8" y1="1" y2="15"/>',
	band: '<rect class="band" x="1" y="1" width="14" height="14" rx="2"/>',
	sd: '<rect class="sd" x="1" y="1" width="14" height="14" rx="2"/>',
	se: '<line class="se" x1="0" x2="16" y1="8" y2="8"/>',
};

const drawLegend = (section: Section, before?: SavedRun) => {
	if (!section.chart) {
		return "";
	}
	const target = section.columns.find((column) => column.role === "target");
	const isDistribution = section.chart === "distribution";
	const hasSe =
		section.chart === "axis" &&
		section.columns.some((column) => column.role === "se");

	const items: [keyof typeof LEGEND_MARKS, string][] = [
		["now", isDistribution ? "Average" : "Now"],
	];
	if (before) {
		items.push(["old", "Before"]);
	}
	if (target) {
		items.push([
			"target",
			section.chart === "range" ? "NBA average" : target.title,
		]);
	}
	if (section.chart === "range") {
		items.push(["band", section.rangeTitle ?? "Lowest to highest NBA season"]);
	}
	if (isDistribution) {
		items.push(["sd", "Within 1 SD"]);
	}
	if (hasSe) {
		items.push(["se", "2 standard errors"]);
	}

	return `<div class="legend">${items
		.map(
			([mark, label]) =>
				`<span><svg width="16" height="16" aria-hidden="true">${LEGEND_MARKS[mark]}</svg>${escape(label)}</span>`,
		)
		.join("")}</div>`;
};

const CHANGES = {
	closer: '<span class="closer">✓ closer</span>',
	further: '<span class="further">✗ further</span>',
};

const getId = ({ title }: Section | SectionGroup) => {
	return title.toLowerCase().replaceAll(/[^\da-z]+/g, "-");
};

const drawSection = (section: Section, before?: SavedRun) => {
	const isRange = section.chart === "range";
	const showChange = isRange && before !== undefined;

	const header = [
		"<th></th>",
		...section.columns.flatMap((column) => [
			...(before && column.compare ? ["<th>Before</th>"] : []),
			`<th${column.title.length > 8 ? ' class="wrap"' : ""}>${escapeLabel(column.title)}</th>`,
		]),
		...(isRange ? ["<th>NBA range</th>"] : []),
		...(section.chart ? ["<th></th>"] : []),
		...(showChange ? ["<th></th>"] : []),
	];

	const rows = section.rows.map((row) => {
		const cells = section.columns.flatMap((column, i) => {
			const old = before?.values[getKey(section, row.label, column)];
			return [
				...(before && column.compare
					? [`<td class="muted">${format(old, row, column)}</td>`]
					: []),
				`<td class="${column.role === "now" ? "main" : column.compare ? "" : "muted"}">${format(row.values[i], row, column)}</td>`,
			];
		});
		const { change } = getInfo(section, row, before);
		return `<tr><th scope="row">${escapeLabel(row.label)}</th>${cells.join("")}${
			isRange ? `<td class="muted range">${formatRange(row)}</td>` : ""
		}${
			section.chart
				? `<td class="chart">${drawChart(section, row, before)}</td>`
				: ""
		}${showChange ? `<td class="status">${change ? CHANGES[change] : ""}</td>` : ""}</tr>`;
	});

	const table = `<div class="scroll"><table>
<thead><tr>${header.join("")}</tr></thead>
<tbody>
${rows.join("\n")}
</tbody>
</table></div>`;

	return `<section id="${getId(section)}">
<h3>${escape(section.title)}${section.subtitle ? ` <small>${escape(section.subtitle)}</small>` : ""}</h3>
${drawCharts(section, before)}
${drawLegend(section, before)}
${rows.length > 0 ? table : ""}
${(section.notes ?? []).map((note) => `<p class="note">* ${escape(note)}</p>`).join("\n")}
</section>`;
};

const drawSummary = (sections: Section[], before?: SavedRun) => {
	const infos = sections
		.filter((section) => section.chart === "range")
		.flatMap((section) =>
			section.rows
				.filter((row) => row.range)
				.map((row) => getInfo(section, row, before)),
		);
	if (infos.length === 0) {
		return "";
	}

	const numInRange = infos.filter((info) => info.inRange).length;
	const parts = [
		`<b>${numInRange} of ${infos.length}</b> numbers are in the range of recent NBA seasons`,
	];
	if (before) {
		const numOldInRange = infos.filter((info) => info.oldInRange).length;
		const count = (change: "closer" | "further") =>
			infos.filter((info) => info.change === change).length;
		parts[0] += ` (${numOldInRange} before)`;
		parts.push(
			`<span class="closer">✓ ${count("closer")} closer</span> to the NBA than before`,
			`<span class="further">✗ ${count("further")} further</span>`,
		);
	}
	return `<p class="summary">${parts.map((part) => `<span>${part}</span>`).join("")}</p>`;
};

const CSS = `
:root {
	color-scheme: light dark;
	--page: light-dark(#f9f9f9, #0b0b0b);
	--surface: light-dark(#ffffff, #191919);
	--text: light-dark(#191919, #efefef);
	--muted: light-dark(#666666, #9c9c9c);
	--grid: light-dark(#e7e7e7, #303030);
	--band: light-dark(#dcdcdc, #424242);
	--now: light-dark(#257de0, #338ced);
	--sd: light-dark(#cce3fd, #0e3d7e);
	--closer: light-dark(#006c10, #0aac23);
	--further: light-dark(#dc3c3d, #eb6263);
}
body { margin: 0; padding: 24px; background: var(--page); color: var(--text); font: 14px/1.4 system-ui, sans-serif; }
h1 { margin: 0; font-size: 22px; }
h3 { margin: 0 0 8px; font-size: 16px; }
h3 small { color: var(--muted); font-size: 13px; font-weight: normal; }
a { color: var(--now); }
nav { margin: 12px 0 20px; }
nav div { display: flex; flex-wrap: wrap; gap: 4px 16px; }
.group { margin: 28px 0 12px; font-size: 19px; scroll-margin-top: 16px; }
.sections { columns: 700px; column-gap: 16px; }
section { background: var(--surface); border: 1px solid var(--grid); border-radius: 8px; padding: 16px; margin-bottom: 16px; break-inside: avoid; scroll-margin-top: 16px; }
.meta, .note, .muted { color: var(--muted); }
.meta { margin: 4px 0 0; }
.note { margin: 8px 0 0; font-size: 13px; }
.warning { margin: 12px 0 0; }
.summary { display: flex; flex-wrap: wrap; gap: 4px 24px; margin: 16px 0 0; font-size: 16px; }
.legend { display: flex; flex-wrap: wrap; gap: 4px 16px; margin-bottom: 8px; color: var(--muted); font-size: 13px; }
.legend span { display: inline-flex; align-items: center; gap: 6px; }
.scroll { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; }
th, td { padding: 1px 6px; text-align: right; white-space: nowrap; }
thead th { color: var(--muted); font-size: 12px; font-weight: normal; vertical-align: bottom; }
.wrap { white-space: normal; }
tbody th { min-width: 84px; font-weight: normal; padding-left: 0; text-align: left; white-space: normal; }
tbody tr { border-top: 1px solid var(--grid); height: 26px; }
tbody tr:hover { background: var(--page); }
.main { font-weight: 600; }
.range { font-size: 12px; }
.chart { padding: 0 4px; width: ${CHART_WIDTH}px; }
.status { min-width: 60px; padding-right: 0; text-align: left; font-size: 13px; }
.closer { color: var(--closer); }
.further { color: var(--further); }
svg { display: block; }
.axis { stroke: var(--grid); }
.zero { stroke: var(--muted); }
.band { fill: var(--band); }
.sd { fill: var(--sd); }
.target { stroke: var(--text); stroke-width: 2; }
.se { stroke: var(--now); stroke-width: 2; }
.change { stroke: var(--muted); stroke-width: 2; }
.now { fill: var(--now); stroke: var(--surface); stroke-width: 2; paint-order: stroke; }
.old { fill: var(--surface); stroke: var(--muted); stroke-width: 2; }
details { color: var(--muted); font-size: 12px; }
summary { cursor: pointer; }
${CHARTS_CSS}`;

export const toHtml = ({
	before,
	description,
	groups,
	warnings,
}: {
	before?: SavedRun;
	description: string;
	groups: SectionGroup[];
	warnings: string[];
}) => {
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Basketball game sim scorecard</title>
<style>${CSS}</style>
</head>
<body>
<h1>Basketball game sim scorecard</h1>
<p class="meta">${escape(description)}</p>
${warnings.map((warning) => `<p class="warning"><b>Warning:</b> ${escape(warning)}</p>`).join("\n")}
${drawSummary(
	groups.flatMap(({ sections }) => sections),
	before,
)}
<nav>${groups.map((group) => `<div><b>${escape(group.title)}</b>${group.sections.map((section) => `<a href="#${getId(section)}">${escape(section.title)}</a>`).join("")}</div>`).join("\n")}</nav>
<main>
${groups
	.map(
		(group) => `<h2 class="group">${escape(group.title)}</h2>
<div class="sections">
${group.sections.map((section) => drawSection(section, before)).join("\n")}
</div>`,
	)
	.join("\n")}
</main>
<div id="tooltip" hidden></div>
<script>${CHARTS_SCRIPT}</script>
</body>
</html>
`;
};
