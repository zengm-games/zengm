import {
	escape,
	format,
	getChartKey,
	OTHER_RUN_TITLES,
	type Chart,
	type OtherRun,
	type ScatterChart,
	type Section,
	type SeriesChart,
} from "./section.ts";

// The big charts above the table in a section. The small ones in each row of a table are in report.ts

const WIDTH = 330;
const SERIES_HEIGHT = 170;
const SCATTER_HEIGHT = 300;
const PADDING = { top: 8, right: 12, bottom: 20, left: 34 };
const SCATTER_PADDING = { ...PADDING, bottom: 34 };

// In the order they're shown in tooltips and tables
const ROLE_TITLES = { target: "NBA", ...OTHER_RUN_TITLES, now: "Now" };
type Role = keyof typeof ROLE_TITLES;
const ROLES = Object.keys(ROLE_TITLES) as Role[];

type Range = [number, number];

// About 5 round numbers
const getTicks = ([min, max]: Range) => {
	const roughStep = (max - min) / 5 || 1;
	const power = 10 ** Math.floor(Math.log10(roughStep));
	const step =
		power *
		([1, 2, 2.5, 5, 10].find((number) => number * power >= roughStep) ?? 10);
	const ticks = [];
	for (let i = Math.ceil(min / step); i <= Math.floor(max / step); i++) {
		ticks.push(Number((i * step).toPrecision(12)));
	}
	return ticks;
};

const formatTick = (tick: number, sign?: boolean) =>
	format(tick, {
		digits: Number.isInteger(tick) ? 0 : Number.isInteger(tick * 10) ? 1 : 2,
		sign,
	});

const getRange = (values: number[], includeZero: boolean): Range => {
	const all = includeZero ? [0, ...values] : values;
	return all.length === 0 ? [0, 1] : [Math.min(...all), Math.max(...all)];
};

// From numbers to positions in the SVG
const getScales = (
	x: Range,
	y: Range,
	height: number,
	{ bottom, left, right, top }: typeof PADDING,
) => {
	const scale = (
		value: number,
		[min, max]: Range,
		start: number,
		end: number,
	) =>
		Number(
			(start + ((value - min) / (max - min || 1)) * (end - start)).toFixed(1),
		);
	return {
		x: (value: number) => scale(value, x, left, WIDTH - right),
		y: (value: number) => scale(value, y, height - bottom, top),
	};
};
type Scales = ReturnType<typeof getScales>;

const drawYAxis = (y: Range, scales: Scales, sign?: boolean) =>
	getTicks(y).map(
		(tick) =>
			`<line class="${tick === 0 ? "zero" : "axis"}" x1="${PADDING.left}" x2="${WIDTH - PADDING.right}" y1="${scales.y(tick)}" y2="${scales.y(tick)}"/><text x="${PADDING.left - 6}" y="${scales.y(tick) + 4}" text-anchor="end">${formatTick(tick, sign)}</text>`,
	);

const drawSvg = ({
	height,
	parts,
	title,
	tooltip,
}: {
	height: number;
	parts: string[];
	title: string;

	// What the script needs. If there's no y, then the closest x is enough.
	tooltip?: { x: number[]; y?: number[]; text: string[] };
}) =>
	`<svg class="big-chart" viewBox="0 0 ${WIDTH} ${height}" role="img" aria-label="${escape(title)}"${tooltip ? ` data-tooltip="${escape(JSON.stringify(tooltip))}"` : ""}><rect width="100%" height="100%" fill="transparent"/>${parts.join("")}</svg>`;

const isKnown = (value: number | undefined): value is number =>
	value !== undefined && Number.isFinite(value);

type Series = {
	role: Role;
	title: string;
	values: (number | undefined)[];
};

const drawLine = (
	{ role, values }: Series,
	{ x }: SeriesChart,
	scales: Scales,
	thin: boolean,
) => {
	// New segment after any missing value
	let path = "";
	let command = "M";
	for (const [i, value] of values.entries()) {
		if (isKnown(value)) {
			path += `${command}${scales.x(x[i]!)} ${scales.y(value)}`;
			command = "L";
		} else {
			command = "M";
		}
	}
	return `<path class="line ${role}${thin ? " thin" : ""}" d="${path}"/>`;
};

// Bars for the current run, and just the outline for everything it's compared to
const drawHistogram = (
	{ role, values }: Series,
	{ x }: SeriesChart,
	scales: Scales,
	binSize: number,
) => {
	if (role === "now") {
		return values
			.map((value, i) => {
				if (!isKnown(value) || value === 0) {
					return "";
				}
				const left = scales.x(x[i]!) + 0.5;
				const width = scales.x(x[i]! + binSize) - 0.5 - left;
				const top = scales.y(value);
				return `<rect class="bar" x="${left}" y="${top}" width="${width.toFixed(1)}" height="${(scales.y(0) - top).toFixed(1)}"/>`;
			})
			.join("");
	}
	const steps = values
		.map((value, i) => `V${scales.y(value ?? 0)}H${scales.x(x[i]! + binSize)}`)
		.join("");
	return `<path class="line ${role}" d="M${scales.x(x[0]!)} ${scales.y(0)}${steps}V${scales.y(0)}"/>`;
};

const drawSeriesChart = (
	section: Section,
	chart: SeriesChart,
	otherRuns: OtherRun[],
) => {
	const hasLabels = chart.lines.some(({ label }) => label !== undefined);
	const lines: Series[] = chart.lines.map(({ label, role, values }) => ({
		role,
		title: label ?? ROLE_TITLES[role],
		values,
	}));
	if (!hasLabels) {
		for (const { id, run } of otherRuns) {
			const values = chart.x.map(
				(x) => run.values[getChartKey(section, chart, x)],
			);
			if (values.some((value) => value !== undefined)) {
				lines.push({ role: id, title: ROLE_TITLES[id], values });
			}
		}

		// The current run is last, so nothing covers it
		lines.sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role));
	}

	const isHistogram = chart.type === "histogram";
	const binSize = isHistogram ? chart.x[1]! - chart.x[0]! : 0;
	const xRange: Range = [chart.x[0]!, chart.x.at(-1)! + binSize];
	const yRange = getRange(
		lines.flatMap(({ values }) => values).filter(isKnown),
		!chart.hideZero,
	);
	const scales = getScales(xRange, yRange, SERIES_HEIGHT, PADDING);

	const parts = [
		...drawYAxis(yRange, scales, chart.sign),
		`<text x="${PADDING.left - 6}" y="${SERIES_HEIGHT - 4}" text-anchor="end">${escape(chart.xTitle)}</text>`,
	];
	const xLabelStep = isHistogram ? 20 : xRange[1] - xRange[0] > 40 ? 10 : 5;
	for (
		let x = Math.ceil(xRange[0] / xLabelStep) * xLabelStep;
		x <= xRange[1];
		x += xLabelStep
	) {
		parts.push(
			`<text x="${scales.x(x)}" y="${SERIES_HEIGHT - 4}" text-anchor="middle">${x}</text>`,
		);
	}

	if (isHistogram) {
		// The bars go below the outlines
		const sorted = lines.toSorted(
			(a, b) => Number(b.role === "now") - Number(a.role === "now"),
		);
		parts.push(
			...sorted.map((line) => drawHistogram(line, chart, scales, binSize)),
		);
	} else {
		parts.push(
			...lines.map((line) => drawLine(line, chart, scales, hasLabels)),
		);
	}
	parts.push(
		`<line class="crosshair" y1="${PADDING.top}" y2="${SERIES_HEIGHT - PADDING.bottom}" visibility="hidden"/>`,
	);

	const formatX = (x: number) =>
		isHistogram && binSize > 1 ? `${x}-\u2060${x + binSize - 1}` : String(x);
	const tooltip = {
		x: chart.x.map((x) => scales.x(x + binSize / 2)),
		text: chart.x.map((x, i) =>
			[
				`${chart.xTitle} ${formatX(x)}`.trim(),
				...lines.map(
					({ title, values }) => `${title}: ${format(values[i], chart) || "?"}`,
				),
			].join("\n"),
		),
	};

	const table = hasLabels
		? ""
		: `<details><summary>Numbers</summary><div class="scroll"><table>
<thead><tr><th scope="col">${escape(chart.xTitle)}</th>${lines.map(({ title }) => `<th>${title}</th>`).join("")}</tr></thead>
<tbody>${chart.x.map((x, i) => `<tr><th scope="row">${formatX(x)}</th>${lines.map(({ values }) => `<td>${format(values[i], chart)}</td>`).join("")}</tr>`).join("")}</tbody>
</table></div></details>`;

	return `<figure>
<figcaption>${escape(chart.title)}</figcaption>
${drawSvg({ height: SERIES_HEIGHT, parts, title: chart.title, tooltip: hasLabels ? undefined : tooltip })}
${table}
</figure>`;
};

const drawScatterChart = (chart: ScatterChart) => {
	const points = chart.points.filter(({ x, y }) => isKnown(x) && isKnown(y));
	const allX = points.map(({ x }) => x);
	const allY = points.map(({ y }) => y);

	// Same scale on both axes, so it's easy to see what's above and below the diagonal
	const both = getRange([...allX, ...allY], false);
	const xRange = chart.diagonal ? both : getRange(allX, false);
	const yRange = chart.diagonal ? both : getRange(allY, false);
	const scales = getScales(xRange, yRange, SCATTER_HEIGHT, SCATTER_PADDING);

	const bottom = SCATTER_HEIGHT - SCATTER_PADDING.bottom;
	const parts = [
		...drawYAxis(yRange, scales, chart.sign),
		...getTicks(xRange).map(
			(tick) =>
				`<line class="${tick === 0 ? "zero" : "axis"}" x1="${scales.x(tick)}" x2="${scales.x(tick)}" y1="${SCATTER_PADDING.top}" y2="${bottom}"/><text x="${scales.x(tick)}" y="${bottom + 14}" text-anchor="middle">${formatTick(tick, chart.sign)}</text>`,
		),
		`<text x="${(SCATTER_PADDING.left + WIDTH - SCATTER_PADDING.right) / 2}" y="${SCATTER_HEIGHT - 4}" text-anchor="middle">${escape(chart.xTitle)}</text>`,
	];
	if (chart.diagonal) {
		parts.push(
			`<line class="diagonal" x1="${scales.x(both[0])}" y1="${scales.y(both[0])}" x2="${scales.x(both[1])}" y2="${scales.y(both[1])}"/>`,
		);
	}

	const x = allX.map(scales.x);
	const y = allY.map(scales.y);
	parts.push(
		...points.map(
			(_, i) => `<circle class="point" cx="${x[i]}" cy="${y[i]}" r="3"/>`,
		),
		'<circle class="highlight" r="5" visibility="hidden"/>',
	);

	const text = points.map((point) =>
		[
			point.label,
			`${chart.yTitle}: ${format(point.y, chart)}`,
			`${chart.xTitle}: ${format(point.x, chart)}`,
		].join("\n"),
	);

	return `<figure>
<figcaption>${escape(chart.title)}</figcaption>
${drawSvg({ height: SCATTER_HEIGHT, parts, title: chart.title, tooltip: { x, y, text } })}
</figure>`;
};

const drawLegend = (charts: SeriesChart[], otherRuns: OtherRun[]) => {
	const hasLabels = charts[0]!.lines.some(({ label }) => label !== undefined);
	if (hasLabels) {
		return "";
	}
	const roles: Role[] = ["now", ...otherRuns.map(({ id }) => id)];
	if (charts.some(({ lines }) => lines.some(({ role }) => role === "target"))) {
		roles.push("target");
	}
	const isHistogram = charts[0]!.type === "histogram";
	const drawMark = (role: Role) =>
		isHistogram && role === "now"
			? '<rect class="bar" x="3" y="2" width="14" height="12"/>'
			: `<path class="line ${role}" d="M0 8L20 8"/>`;
	return `<div class="legend">${roles
		.map(
			(role) =>
				`<span><svg width="20" height="16" aria-hidden="true">${drawMark(role)}</svg>${ROLE_TITLES[role]}</span>`,
		)
		.join("")}</div>`;
};

const isSeries = (chart: Chart): chart is SeriesChart =>
	chart.type !== "scatter";

export const drawCharts = (section: Section, otherRuns: OtherRun[]) => {
	const charts = section.charts ?? [];
	if (charts.length === 0) {
		return "";
	}
	const seriesCharts = charts.filter(isSeries);
	return `${
		seriesCharts.length > 0 ? drawLegend(seriesCharts, otherRuns) : ""
	}<div class="big-charts">${charts
		.map((chart) =>
			isSeries(chart)
				? drawSeriesChart(section, chart, otherRuns)
				: drawScatterChart(chart),
		)
		.join("\n")}</div>`;
};

export const CHARTS_CSS = `
.big-charts { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(280px, 100%), 1fr)); gap: 16px; margin-bottom: 8px; }
figure { margin: 0; min-width: 0; }
figcaption { margin-bottom: 4px; font-size: 13px; }
.big-chart { width: 100%; height: auto; }
.big-chart text { fill: var(--muted); font-size: 11px; font-variant-numeric: tabular-nums; }
.line { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; paint-order: normal; }
.line.now { stroke: var(--now); }
.line.old { fill: none; stroke-dasharray: 2 4; }
.line.master { fill: none; stroke: var(--master); stroke-dasharray: 7 4; }
.line.target { stroke: var(--text); }
.line.thin { stroke-width: 1.5; opacity: 0.6; }
.line.thin:hover { stroke-width: 3; opacity: 1; }
.bar { fill: var(--now); }
.point { fill: var(--now); opacity: 0.35; }
.highlight { fill: var(--now); stroke: var(--text); stroke-width: 2; }
.diagonal { stroke: var(--muted); stroke-width: 1.5; stroke-dasharray: 6 4; }
.crosshair { stroke: var(--muted); }
#tooltip { position: fixed; padding: 6px 8px; background: var(--surface); border: 1px solid var(--grid); border-radius: 4px; box-shadow: 0 2px 8px rgb(0 0 0 / 20%); font-size: 12px; font-variant-numeric: tabular-nums; pointer-events: none; white-space: pre; }
`;

// Show the values at the closest x or the closest point
export const CHARTS_SCRIPT = `
const tooltip = document.getElementById("tooltip");
for (const svg of document.querySelectorAll("[data-tooltip]")) {
	const { x, y, text } = JSON.parse(svg.dataset.tooltip);
	const mark = svg.querySelector(".crosshair, .highlight");
	svg.addEventListener("pointermove", (event) => {
		const rect = svg.getBoundingClientRect();
		const scale = svg.viewBox.baseVal.width / rect.width;
		const mouseX = (event.clientX - rect.left) * scale;
		const mouseY = (event.clientY - rect.top) * scale;
		let closest = 0;
		let minDistance = Infinity;
		for (const [i, value] of x.entries()) {
			const distance = Math.hypot(value - mouseX, y ? y[i] - mouseY : 0);
			if (distance < minDistance) {
				closest = i;
				minDistance = distance;
			}
		}
		if (y) {
			mark.setAttribute("cx", x[closest]);
			mark.setAttribute("cy", y[closest]);
		} else {
			mark.setAttribute("x1", x[closest]);
			mark.setAttribute("x2", x[closest]);
		}
		mark.setAttribute("visibility", "visible");
		tooltip.textContent = text[closest];
		tooltip.hidden = false;
		tooltip.style.left = Math.min(event.clientX + 12, innerWidth - tooltip.offsetWidth - 8) + "px";
		tooltip.style.top = Math.min(event.clientY + 12, innerHeight - tooltip.offsetHeight - 8) + "px";
	});
	svg.addEventListener("pointerleave", () => {
		mark.setAttribute("visibility", "hidden");
		tooltip.hidden = true;
	});
}
`;
