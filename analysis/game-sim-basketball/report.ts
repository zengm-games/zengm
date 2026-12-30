import { CHARTS_CSS, CHARTS_SCRIPT, drawCharts } from "./charts.ts";
import {
	escape,
	format,
	getKey,
	getRunsWithSection,
	OTHER_RUN_TITLES,
	type Column,
	type OtherRun,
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
const getInfo = (section: Section, row: Row, otherRuns: OtherRun[]) => {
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

	const isInRange = (value: number | undefined) =>
		row.range !== undefined &&
		value !== undefined &&
		value >= row.range[0] &&
		value <= row.range[1];

	// Is the current run closer to the NBA than another one, by more than you'd expect from luck?
	const getChange = (
		other: number | undefined,
		otherSe: number | undefined,
	) => {
		if (
			section.chart === "range" &&
			now !== undefined &&
			other !== undefined &&
			target !== undefined &&
			se !== undefined &&
			otherSe !== undefined &&
			!(isInRange(now) && isInRange(other))
		) {
			const improvement = Math.abs(other - target) - Math.abs(now - target);
			if (Math.abs(improvement) > 2 * Math.hypot(se, otherSe)) {
				return improvement > 0 ? ("closer" as const) : ("further" as const);
			}
		}
	};

	return {
		inRange: isInRange(now),
		now,

		// Same order as otherRuns
		others: otherRuns.map(({ id, run }) => {
			const value = get("now", run);
			return {
				change: getChange(value, get("se", run)),
				id,
				inRange: isInRange(value),
				value,
			};
		}),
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

// Different shapes, so it doesn't only depend on the color
const drawCircle = (className: string) => (x: number, y: number) =>
	`<circle class="${className}" cx="${x}" cy="${y}" r="4.5"/>`;
const MARKS: Record<"now" | OtherRun["id"], (x: number, y: number) => string> =
	{
		now: drawCircle("now"),
		old: drawCircle("old"),
		master: (x, y) =>
			`<path class="master" d="M${x} ${y - 6}l6 6l-6 6l-6 -6z"/>`,
	};

const drawChart = (section: Section, row: Row, otherRuns: OtherRun[]) => {
	const { now, others, sd, se, target } = getInfo(section, row, otherRuns);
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
			const info = getInfo(section, other, otherRuns);
			return [
				info.now,
				info.target,
				...info.others.map(({ value }) => value),
			].filter((value) => value !== undefined);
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
	const drawMark = (value: number, className: "now" | OtherRun["id"]) => {
		const x = scale(value);

		// Arrow for values that don't fit
		if (value < domain[0]) {
			return `<path class="${className}" d="M${x - 6} ${y}l9 -5.5v11z"/>`;
		}
		if (value > domain[1]) {
			return `<path class="${className}" d="M${x + 6} ${y}l-9 -5.5v11z"/>`;
		}
		return MARKS[className](x, y);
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
	const knownOthers = others.flatMap(({ id, value }) =>
		value === undefined ? [] : [{ id, value }],
	);
	parts.push(
		...knownOthers.map(({ value }) =>
			drawLine(scale(value), scale(now), "change"),
		),
		...knownOthers.map(({ id, value }) => drawMark(value, id)),
		drawMark(now, "now"),
	);

	const targetColumn = section.columns.find(
		(column) => column.role === "target",
	);
	const title = [
		row.label,
		...knownOthers.map(
			({ id, value }) => `${OTHER_RUN_TITLES[id]}: ${format(value, row)}`,
		),
		`Now: ${format(now, row)}`,
		target === undefined
			? undefined
			: `${targetColumn!.title}: ${format(target, row)}`,
		row.range ? `NBA range: ${formatRange(row)}` : undefined,
	].filter((line) => line !== undefined);

	return `<svg viewBox="0 0 ${CHART_WIDTH} ${CHART_HEIGHT}" width="${CHART_WIDTH}" height="${CHART_HEIGHT}" aria-hidden="true"><title>${escape(title.join("\n"))}</title><rect width="100%" height="100%" fill="transparent"/>${parts.join("")}</svg>`;
};

const LEGEND_MARKS = {
	now: MARKS.now(8, 8),
	old: MARKS.old(8, 8),
	master: MARKS.master(8, 8),
	target: '<line class="target" x1="8" x2="8" y1="1" y2="15"/>',
	band: '<rect class="band" x="1" y="1" width="14" height="14" rx="2"/>',
	sd: '<rect class="sd" x="1" y="1" width="14" height="14" rx="2"/>',
	se: '<line class="se" x1="0" x2="16" y1="8" y2="8"/>',
};

const drawLegend = (section: Section, otherRuns: OtherRun[]) => {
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
	for (const { id } of otherRuns) {
		items.push([id, OTHER_RUN_TITLES[id]]);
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

const drawHeader = (section: Section, otherRuns: OtherRun[]) => {
	const isRange = section.chart === "range";
	const otherTitles = otherRuns.map(({ id }) => OTHER_RUN_TITLES[id]);

	// If more than one column is compared, then it needs another row to show which one the other runs belong to
	const grouped =
		otherRuns.length > 0 &&
		section.columns.filter((column) => column.compare).length > 1;
	const rowSpan = grouped ? ' rowspan="2"' : "";

	const top = [
		`<th${rowSpan}></th>`,
		...section.columns.flatMap((column) => {
			const title = escapeLabel(column.title);
			if (grouped && column.compare) {
				return [
					`<th class="column-group" colspan="${otherRuns.length + 1}">${title}</th>`,
				];
			}
			return [
				...(column.compare
					? otherTitles.map((otherTitle) => `<th>${otherTitle}</th>`)
					: []),
				`<th${rowSpan}${column.title.length > 8 ? ' class="wrap"' : ""}>${title}</th>`,
			];
		}),
		...(isRange ? [`<th${rowSpan}>NBA range</th>`] : []),
		...(section.chart ? [`<th${rowSpan}></th>`] : []),
		...(isRange
			? otherTitles.map(
					(title) =>
						`<th${rowSpan} class="status">vs ${title.toLowerCase()}</th>`,
				)
			: []),
	];
	const bottom = grouped
		? section.columns
				.filter((column) => column.compare)
				.flatMap(() => [...otherTitles, "Now"])
				.map((title) => `<th>${title}</th>`)
		: [];

	return [top, bottom]
		.filter((cells) => cells.length > 0)
		.map((cells) => `<tr>${cells.join("")}</tr>`)
		.join("\n");
};

const drawSection = (section: Section, allOtherRuns: OtherRun[]) => {
	const otherRuns = getRunsWithSection(section, allOtherRuns);
	const isRange = section.chart === "range";

	const rows = section.rows.map((row) => {
		const cells = section.columns.flatMap((column, i) => {
			const key = getKey(section, row.label, column);
			return [
				...(column.compare
					? otherRuns.map(
							({ run }) =>
								`<td class="muted">${format(run.values[key], row, column)}</td>`,
						)
					: []),
				`<td class="${column.role === "now" ? "main" : column.compare ? "" : "muted"}">${format(row.values[i], row, column)}</td>`,
			];
		});
		const { others } = getInfo(section, row, otherRuns);
		return `<tr><th scope="row">${escapeLabel(row.label)}</th>${cells.join("")}${
			isRange ? `<td class="muted range">${formatRange(row)}</td>` : ""
		}${
			section.chart
				? `<td class="chart">${drawChart(section, row, otherRuns)}</td>`
				: ""
		}${
			isRange
				? others
						.map(
							({ change }) =>
								`<td class="status">${change ? CHANGES[change] : ""}</td>`,
						)
						.join("")
				: ""
		}</tr>`;
	});

	const table = `<div class="scroll"><table>
<thead>${drawHeader(section, otherRuns)}</thead>
<tbody>
${rows.join("\n")}
</tbody>
</table></div>`;

	return `<section id="${getId(section)}">
<h3>${escape(section.title)}${section.subtitle ? ` <small>${escape(section.subtitle)}</small>` : ""}</h3>
${drawCharts(section, otherRuns)}
${drawLegend(section, otherRuns)}
${rows.length > 0 ? table : ""}
${(section.notes ?? []).map((note) => `<p class="note">* ${escape(note)}</p>`).join("\n")}
</section>`;
};

const SUMMARY_NAMES: Record<OtherRun["id"], string> = {
	master: "on master",
	old: "before",
};

const upperCaseFirstLetter = (text: string) =>
	`${text.charAt(0).toUpperCase()}${text.slice(1)}`;

const drawSummary = (sections: Section[], otherRuns: OtherRun[]) => {
	const infos = sections
		.filter((section) => section.chart === "range")
		.flatMap((section) =>
			section.rows
				.filter((row) => row.range)
				.map((row) => getInfo(section, row, otherRuns)),
		);
	if (infos.length === 0) {
		return "";
	}

	const numInRange = infos.filter((info) => info.inRange).length;
	const lines = [
		`<b>${numInRange} of ${infos.length}</b> numbers are in the range of recent NBA seasons`,
	];
	for (const [i, { id }] of otherRuns.entries()) {
		// Only the numbers that both runs have
		const rows = infos
			.map((info) => ({ inRange: info.inRange, other: info.others[i]! }))
			.filter(({ other }) => other.value !== undefined);
		if (rows.length === 0) {
			continue;
		}
		const count = (change: "closer" | "further") =>
			rows.filter(({ other }) => other.change === change).length;
		const name = SUMMARY_NAMES[id];
		const now =
			rows.length === infos.length
				? ""
				: `, now ${rows.filter((row) => row.inRange).length} of those`;
		lines.push(
			`${upperCaseFirstLetter(name)} it was ${rows.filter(({ other }) => other.inRange).length} of ${rows.length}${now}. <span class="closer">✓ ${count("closer")} are closer</span> to the NBA than ${name}, and <span class="further">✗ ${count("further")} are further</span>`,
		);
	}
	return `<p class="summary">${lines.map((line) => `<span>${line}</span>`).join("")}</p>`;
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
	--master: light-dark(#f47230, #e76624);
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
.summary { display: flex; flex-direction: column; gap: 4px; margin: 16px 0 0; font-size: 16px; }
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
.column-group { padding-left: 24px; }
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
.master { fill: var(--master); stroke: var(--surface); stroke-width: 2; paint-order: stroke; }
details { color: var(--muted); font-size: 12px; }
summary { cursor: pointer; }
${CHARTS_CSS}`;

export const toHtml = ({
	description,
	groups,
	otherRuns,
	warnings,
}: {
	description: string;
	groups: SectionGroup[];
	otherRuns: OtherRun[];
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
	otherRuns,
)}
<nav>${groups.map((group) => `<div><b>${escape(group.title)}</b>${group.sections.map((section) => `<a href="#${getId(section)}">${escape(section.title)}</a>`).join("")}</div>`).join("\n")}</nav>
<main>
${groups
	.map(
		(group) => `<h2 class="group">${escape(group.title)}</h2>
<div class="sections">
${group.sections.map((section) => drawSection(section, otherRuns)).join("\n")}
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
