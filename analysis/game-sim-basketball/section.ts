export type Column = {
	title: string;

	// Show the value from the run in --compare too
	compare?: boolean;

	// How this is used in the chart. "target" is what "now" is compared to, usually the NBA.
	role?: "now" | "se" | "sd" | "target";

	// Show + for positive numbers, if the row wants that
	sign?: false;

	// If it's different than the rest of the row
	digits?: number;
};

export type Row = {
	label: string;
	digits: number;
	unit?: "%";

	// Show + for positive numbers
	sign?: boolean;
	values: (number | undefined)[];

	// Lowest and highest NBA season
	range?: [number, number];
};

// Lines, or a histogram where x is the start of each bin
export type SeriesChart = {
	type: "line" | "histogram";
	title: string;
	x: number[];
	xTitle: string;
	digits: number;

	// The y axis normally includes 0, but that hides small differences between big numbers
	hideZero?: boolean;

	// Show + for positive numbers
	sign?: boolean;

	// "target" is the NBA. If there's a label, then there can be multiple lines with the same role, and they aren't compared with saved runs.
	lines: {
		role: "now" | "target";
		label?: string;
		values: (number | undefined)[];
	}[];
};

export type ScatterChart = {
	type: "scatter";
	title: string;
	xTitle: string;
	yTitle: string;
	digits: number;

	// Show + for positive numbers
	sign?: boolean;

	// For when x and y should be equal
	diagonal?: boolean;
	points: { label: string; x: number; y: number }[];
};

export type Chart = SeriesChart | ScatterChart;

export type Section = {
	title: string;
	subtitle?: string;

	// Can be empty for sections with only charts
	columns: Column[];
	rows: Row[];

	// Not shown, but saved, so other runs can be compared with them. This is for lists where every run has different rows, like the best players.
	savedRows?: Row[];

	charts?: Chart[];
	notes?: string[];

	// range: compare with the range of NBA seasons (or groups of seasons, then set rangeTitle). Each row has its own scale.
	// axis: all rows are on the same scale, from 0 or a custom domain
	// distribution: average and SD of a rating
	chart?: "range" | "axis" | "distribution";
	domain?: [number, number];
	rangeTitle?: string;
};

export type SectionGroup = { title: string; sections: Section[] };

export type SavedRun = {
	// These have to be the same for a fair comparison
	settings: Record<string, number>;

	// Keys identify a number in the scorecard
	values: Record<string, number>;

	// Only if it was a run of another branch
	commit?: string;
};

// What to show next to the current run
export type OtherRun = { id: "master" | "old"; run: SavedRun };

export const OTHER_RUN_TITLES: Record<OtherRun["id"], string> = {
	master: "Master",
	old: "Before",
};

// The upper case title is from when this was printed to the terminal. Changing it would break old saved runs.
export const getKey = (section: Section, label: string, column: Column) => {
	const title = section.title.toUpperCase();
	return [
		section.subtitle ? `${title} (${section.subtitle})` : title,
		label,
		column.title,
	].join("|");
};

export const getChartKey = (
	section: Section,
	chart: SeriesChart,
	x: number,
) => {
	return [section.title, chart.title, x].join("|");
};

const isInRun = (section: Section, run: SavedRun) =>
	section.rows.some((row) =>
		section.columns.some(
			(column) => getKey(section, row.label, column) in run.values,
		),
	) ||
	(section.charts ?? []).some(
		(chart) =>
			chart.type !== "scatter" &&
			chart.x.some((x) => getChartKey(section, chart, x) in run.values),
	);

// Saved runs don't always have all sections
export const getRunsWithSection = (section: Section, runs: OtherRun[]) =>
	runs.filter(({ run }) => isInRun(section, run));

export const toSavedRun = (
	sections: Section[],
	settings: SavedRun["settings"],
	commit?: string,
): SavedRun => {
	const values: SavedRun["values"] = {};
	for (const section of sections) {
		for (const chart of section.charts ?? []) {
			// There are too many points to save
			if (chart.type === "scatter") {
				continue;
			}

			const line = chart.lines.find(
				({ label, role }) => role === "now" && label === undefined,
			);
			for (const [i, value] of (line?.values ?? []).entries()) {
				if (value !== undefined && Number.isFinite(value)) {
					values[getChartKey(section, chart, chart.x[i]!)] = Number(
						value.toFixed(3),
					);
				}
			}
		}

		for (const row of [...section.rows, ...(section.savedRows ?? [])]) {
			for (const [i, column] of section.columns.entries()) {
				const value = row.values[i];
				if (value !== undefined && Number.isFinite(value)) {
					values[getKey(section, row.label, column)] = value;
				}
			}
		}
	}
	return { settings, values, commit };
};

export const escape = (text: string) => {
	return text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
};

export const format = (
	value: number | undefined,
	row: Pick<Row, "digits" | "sign" | "unit">,
	column?: Column,
) => {
	if (value === undefined || !Number.isFinite(value)) {
		return "";
	}
	const text = value
		.toFixed(column?.digits ?? row.digits)
		.replace(/^-(0(\.0+)?)$/, "$1");
	const sign = row.sign && column?.sign !== false && Number(text) > 0;
	return `${sign ? "+" : ""}${text.replace("-", "−")}${row.unit ?? ""}`;
};
