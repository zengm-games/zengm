export type Column = {
	title: string;

	// Show the value from the run in --compare too
	compare?: boolean;

	// How this is used in the chart. "target" is what "now" is compared to, usually the NBA.
	role?: "now" | "se" | "sd" | "target";

	// Show + for positive numbers, if the row wants that
	sign?: false;
};

type Row = {
	label: string;
	digits: number;
	unit?: "%";

	// Show + for positive numbers
	sign?: boolean;
	values: (number | undefined)[];

	// Lowest and highest NBA season
	range?: [number, number];
};

export type LineChart = {
	title: string;
	x: number[];
	xTitle: string;
	digits: number;

	// Show + for positive numbers
	sign?: boolean;

	// "target" is the NBA. If there's a label, then there can be multiple lines with the same role, and they aren't compared with saved runs.
	lines: {
		role: "now" | "target";
		label?: string;
		values: (number | undefined)[];
	}[];
};

export type Section = {
	title: string;
	subtitle?: string;

	// Can be empty for sections with only line charts
	columns: Column[];
	rows: Row[];

	charts?: LineChart[];
	notes?: string[];

	// range: compare with the range of NBA seasons (or groups of seasons, then set rangeTitle). Each row has its own scale.
	// axis: all rows are on the same scale, from 0 or a custom domain
	// distribution: average and SD of a rating
	chart?: "range" | "axis" | "distribution";
	domain?: [number, number];
	rangeTitle?: string;
};

export type SavedRun = {
	// These have to be the same for a fair comparison
	settings: Record<string, number>;

	// Keys identify a number in the scorecard
	values: Record<string, number>;
};

// The upper case title is from when this was printed to the terminal. Changing it would break old saved runs.
const getKey = (section: Section, label: string, column: Column) => {
	const title = section.title.toUpperCase();
	return [
		section.subtitle ? `${title} (${section.subtitle})` : title,
		label,
		column.title,
	].join("|");
};

const getLineChartKey = (section: Section, chart: LineChart, x: number) => {
	return [section.title, chart.title, x].join("|");
};

export const toSavedRun = (
	sections: Section[],
	settings: SavedRun["settings"],
): SavedRun => {
	const values: SavedRun["values"] = {};
	for (const section of sections) {
		for (const chart of section.charts ?? []) {
			const line = chart.lines.find(
				({ label, role }) => role === "now" && label === undefined,
			);
			for (const [i, value] of (line?.values ?? []).entries()) {
				if (value !== undefined && Number.isFinite(value)) {
					values[getLineChartKey(section, chart, chart.x[i]!)] = Number(
						value.toFixed(3),
					);
				}
			}
		}

		for (const row of section.rows) {
			for (const [i, column] of section.columns.entries()) {
				const value = row.values[i];
				if (value !== undefined && Number.isFinite(value)) {
					values[getKey(section, row.label, column)] = value;
				}
			}
		}
	}
	return { settings, values };
};

const escape = (text: string) => {
	return text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
};

const format = (
	value: number | undefined,
	row: Pick<Row, "digits" | "sign" | "unit">,
	column?: Column,
) => {
	if (value === undefined || !Number.isFinite(value)) {
		return "";
	}
	const text = value.toFixed(row.digits).replace(/^-(0(\.0+)?)$/, "$1");
	const sign = row.sign && column?.sign !== false && Number(text) > 0;
	return `${sign ? "+" : ""}${text.replace("-", "−")}${row.unit ?? ""}`;
};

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

const LINE_CHART_WIDTH = 330;
const LINE_CHART_HEIGHT = 170;
const LINE_CHART_PADDING = { top: 8, right: 8, bottom: 20, left: 34 };

const LINE_TITLES = { target: "NBA", old: "Before", now: "Now" };

// About 5 round numbers
const getTicks = (min: number, max: number) => {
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

const drawLineChart = (
	section: Section,
	chart: LineChart,
	before?: SavedRun,
) => {
	const hasLabels = chart.lines.some(({ label }) => label !== undefined);
	const lines: {
		role: keyof typeof LINE_TITLES;
		title: string;
		values: (number | undefined)[];
	}[] = chart.lines.map(({ label, role, values }) => ({
		role,
		title: label ?? LINE_TITLES[role],
		values,
	}));
	if (before && !hasLabels) {
		const values = chart.x.map(
			(x) => before.values[getLineChartKey(section, chart, x)],
		);
		if (values.some((value) => value !== undefined)) {
			// Below the current run
			lines.splice(1, 0, { role: "old", title: LINE_TITLES.old, values });
		}
	}

	const allValues = lines
		.flatMap(({ values }) => values)
		.filter((value) => value !== undefined);
	const min = Math.min(0, ...allValues);
	const max = Math.max(0, ...allValues);
	const ticks = getTicks(min, max);
	const { bottom, left, right, top } = LINE_CHART_PADDING;
	const round = (value: number) => Number(value.toFixed(1));
	const scaleX = (x: number) =>
		round(
			left +
				((x - chart.x[0]!) / (chart.x.at(-1)! - chart.x[0]!)) *
					(LINE_CHART_WIDTH - left - right),
		);
	const scaleY = (y: number) =>
		round(
			top + ((max - y) / (max - min || 1)) * (LINE_CHART_HEIGHT - top - bottom),
		);

	const parts = ticks.flatMap((tick) => [
		`<line class="${tick === 0 ? "zero" : "axis"}" x1="${left}" x2="${LINE_CHART_WIDTH - right}" y1="${scaleY(tick)}" y2="${scaleY(tick)}"/>`,
		`<text x="${left - 6}" y="${scaleY(tick) + 4}" text-anchor="end">${format(tick, { digits: Number.isInteger(tick) ? 0 : Number.isInteger(tick * 10) ? 1 : 2, sign: chart.sign })}</text>`,
	]);
	parts.push(
		`<text x="${left - 6}" y="${LINE_CHART_HEIGHT - 4}" text-anchor="end">${escape(chart.xTitle)}</text>`,
	);
	for (const x of chart.x) {
		if (x % (chart.x.length > 40 ? 10 : 5) === 0) {
			parts.push(
				`<text x="${scaleX(x)}" y="${LINE_CHART_HEIGHT - 4}" text-anchor="middle">${x}</text>`,
			);
		}
	}

	for (const { role, values } of lines) {
		// New segment after any missing value
		let path = "";
		let command = "M";
		for (const [i, value] of values.entries()) {
			if (value === undefined || !Number.isFinite(value)) {
				command = "M";
			} else {
				path += `${command}${scaleX(chart.x[i]!)} ${scaleY(value)}`;
				command = "L";
			}
		}
		parts.push(
			`<path class="line ${role}${hasLabels ? " thin" : ""}" d="${path}"/>`,
		);
	}

	// Everything needed for the tooltip
	const data = {
		x: chart.x.map(scaleX),
		text: chart.x.map((x, i) =>
			[
				`${chart.xTitle} ${x}`,
				...(hasLabels
					? []
					: lines.map(
							({ title, values }) =>
								`${title}: ${format(values[i], chart) || "?"}`,
						)),
			].join("\n"),
		),
	};

	const table = hasLabels
		? ""
		: `<details><summary>Numbers</summary><div class="scroll"><table>
<thead><tr><th scope="col">${escape(chart.xTitle)}</th>${lines.map(({ title }) => `<th>${title}</th>`).join("")}</tr></thead>
<tbody>${chart.x.map((x, i) => `<tr><th scope="row">${x}</th>${lines.map(({ values }) => `<td>${format(values[i], chart)}</td>`).join("")}</tr>`).join("")}</tbody>
</table></div></details>`;

	return `<figure>
<figcaption>${escape(chart.title)}</figcaption>
<svg class="line-chart" viewBox="0 0 ${LINE_CHART_WIDTH} ${LINE_CHART_HEIGHT}" role="img" aria-label="${escape(chart.title)}"${hasLabels ? "" : ` data-tooltip="${escape(JSON.stringify(data))}"`}><rect width="100%" height="100%" fill="transparent"/>${parts.join("")}<line class="crosshair" y1="${top}" y2="${LINE_CHART_HEIGHT - bottom}" visibility="hidden"/></svg>
${table}
</figure>`;
};

const drawLineCharts = (section: Section, before?: SavedRun) => {
	if (!section.charts) {
		return "";
	}
	const hasLabels = section.charts[0]!.lines.some(
		({ label }) => label !== undefined,
	);
	const roles = hasLabels
		? []
		: (["now", ...(before ? ["old"] : []), "target"] as const);
	return `${
		roles.length === 0
			? ""
			: `<div class="legend">${roles
					.map(
						(role) =>
							`<span><svg width="20" height="16" aria-hidden="true"><path class="line ${role}" d="M0 8L20 8"/></svg>${LINE_TITLES[role as keyof typeof LINE_TITLES]}</span>`,
					)
					.join("")}</div>`
	}<div class="line-charts">${section.charts
		.map((chart) => drawLineChart(section, chart, before))
		.join("\n")}</div>`;
};

const CHANGES = {
	closer: '<span class="closer">✓ closer</span>',
	further: '<span class="further">✗ further</span>',
};

const getId = (section: Section) => {
	return section.title.toLowerCase().replaceAll(" ", "-");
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
<h2>${escape(section.title)}${section.subtitle ? ` <small>${escape(section.subtitle)}</small>` : ""}</h2>
${drawLineCharts(section, before)}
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
h2 { margin: 0 0 8px; font-size: 16px; }
h2 small { color: var(--muted); font-size: 13px; font-weight: normal; }
a { color: var(--now); }
nav { display: flex; flex-wrap: wrap; gap: 4px 16px; margin: 12px 0 20px; }
main { columns: 700px; column-gap: 16px; }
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
.line-charts { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px; }
figure { margin: 0; min-width: 0; }
figcaption { margin-bottom: 4px; font-size: 13px; }
.line-chart { width: 100%; height: auto; }
.line-chart text { fill: var(--muted); font-size: 11px; font-variant-numeric: tabular-nums; }
.line { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; paint-order: normal; }
.line.now { stroke: var(--now); }
.line.old { fill: none; stroke-dasharray: 2 4; }
.line.target { stroke: var(--text); }
.line.thin { stroke-width: 1.5; opacity: 0.6; }
.line.thin:hover { stroke-width: 3; opacity: 1; }
.crosshair { stroke: var(--muted); }
details { color: var(--muted); font-size: 12px; }
summary { cursor: pointer; }
#tooltip { position: fixed; padding: 6px 8px; background: var(--surface); border: 1px solid var(--grid); border-radius: 4px; box-shadow: 0 2px 8px rgb(0 0 0 / 20%); font-size: 12px; font-variant-numeric: tabular-nums; pointer-events: none; white-space: pre; }
`;

// Show the values at the closest x in line charts
const SCRIPT = `
const tooltip = document.getElementById("tooltip");
for (const svg of document.querySelectorAll("[data-tooltip]")) {
	const { x, text } = JSON.parse(svg.dataset.tooltip);
	const crosshair = svg.querySelector(".crosshair");
	svg.addEventListener("pointermove", (event) => {
		const rect = svg.getBoundingClientRect();
		const mouseX = ((event.clientX - rect.left) / rect.width) * svg.viewBox.baseVal.width;
		let i = 0;
		for (const [j, value] of x.entries()) {
			if (Math.abs(value - mouseX) < Math.abs(x[i] - mouseX)) {
				i = j;
			}
		}
		crosshair.setAttribute("x1", x[i]);
		crosshair.setAttribute("x2", x[i]);
		crosshair.setAttribute("visibility", "visible");
		tooltip.textContent = text[i];
		tooltip.hidden = false;
		tooltip.style.left = Math.min(event.clientX + 12, innerWidth - tooltip.offsetWidth - 8) + "px";
		tooltip.style.top = Math.min(event.clientY + 12, innerHeight - tooltip.offsetHeight - 8) + "px";
	});
	svg.addEventListener("pointerleave", () => {
		crosshair.setAttribute("visibility", "hidden");
		tooltip.hidden = true;
	});
}
`;

export const toHtml = ({
	before,
	description,
	sections,
	warnings,
}: {
	before?: SavedRun;
	description: string;
	sections: Section[];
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
${drawSummary(sections, before)}
<nav>${sections.map((section) => `<a href="#${getId(section)}">${escape(section.title)}</a>`).join("")}</nav>
<main>
${sections.map((section) => drawSection(section, before)).join("\n")}
</main>
<div id="tooltip" hidden></div>
<script>${SCRIPT}</script>
</body>
</html>
`;
};
