import { type ChangeEvent, type FormEvent, useId } from "react";
import { Dropdown } from "react-bootstrap";
import clsx from "clsx";
import { helpers } from "../../util/helpers.ts";
import { orderBy } from "../../../common/utils.ts";
import PlayerBioInfoSortButton, {
	type SortType as SortButtonType,
} from "./PlayerBioInfoSortButton.tsx";

export const isInvalidNumber = (number: number) =>
	Number.isNaN(number) || number <= 0;

export const smallColStyle = {
	marginLeft: 10,
	width: 81,
};

// Created when first needed, since this is rarely used
let percentageFormats:
	| {
			large: Intl.NumberFormat;
			small: Intl.NumberFormat;
	  }
	| undefined;

const getPercentageFormats = () => {
	percentageFormats ??= {
		large: new Intl.NumberFormat(undefined, {
			minimumFractionDigits: 1,
			maximumFractionDigits: 1,
		}),

		// Small percentages would round to 0.0%, which is not useful in long lists like names, so show significant digits instead
		small: new Intl.NumberFormat(undefined, {
			maximumSignificantDigits: 2,
		}),
	};
	return percentageFormats;
};

// Each weight's share of the total, which is its probability of being picked, formatted as a percentage. Invalid weights count as 0
export const getPercentages = (weights: string[]) => {
	const numbers = weights.map((weight) => {
		const number = helpers.localeParseFloat(weight);
		return isInvalidNumber(number) ? 0 : number;
	});
	const total = numbers.reduce((sum, x) => sum + x, 0);

	return numbers.map((number) => {
		if (total === 0) {
			return "";
		}

		const percentage = (100 * number) / total;
		if (percentage === 0) {
			return "0%";
		}

		const formats = getPercentageFormats();
		const format = percentage >= 1 ? formats.large : formats.small;
		return `${format.format(percentage)}%`;
	});
};

export const PERCENTAGE_HEADER = "Probability";

// Same padding and line height as an input, so it lines up with the inputs in the same row
export const PercentageText = ({ value }: { value: string }) => (
	<div className="form-control-plaintext text-end text-nowrap">{value}</div>
);

export const RowButton = ({
	className,
	onClick,
	title,
	icon,
}: {
	className: string;
	onClick: () => void;
	title: string;
	icon: string;
}) => {
	return (
		<button
			className={`${className} btn btn-link ps-2 pe-0 py-0 border-0`}
			onClick={onClick}
			style={{ fontSize: 20, marginTop: 10 }}
			title={title}
			aria-label={title}
			type="button"
		>
			<span className={`glyphicon ${icon}`} />
		</button>
	);
};

// A value (college name, first name, etc.) and its relative weight (called frequency in the code), both as strings because they are edited in text inputs
export type WeightedRow = {
	name: string;
	frequency: string;
};

export const validateWeightedRows = (
	rows: WeightedRow[],
	description: string,
) => {
	for (const row of rows) {
		const number = helpers.localeParseFloat(row.frequency);
		if (Number.isNaN(number)) {
			throw new Error(
				`Invalid weight "${row.frequency}" for ${description} "${row.name}"`,
			);
		}
	}
};

type SortType = Exclude<SortButtonType, "countries">;

const isNumeric = (name: string) => /^\d+$/.test(name);

// Jersey numbers sort numerically with "00" before "0", followed by any non-numeric names. Everything else sorts alphabetically
export const sortRowsByName = <T extends WeightedRow>(
	rows: T[],
	sortType: SortType,
	direction: "asc" | "desc",
) => {
	if (sortType !== "jerseyNumbers") {
		return orderBy(rows, "name", direction);
	}

	return orderBy(
		rows,
		[
			(row) => (isNumeric(row.name) ? 0 : 1),
			(row) => (isNumeric(row.name) ? Number(row.name) : 0),
			(row) => row.name.length,
			"name",
		],
		[direction, direction, direction === "asc" ? "desc" : "asc", direction],
	);
};

const Controls = ({
	defaultRows,
	newRowName,
	position,
	rows,
	sortType,
	onChange,
}: {
	defaultRows: WeightedRow[] | undefined;
	newRowName: string;
	position: "top" | "bottom";
	rows: WeightedRow[];
	sortType: SortType;
	onChange: (rows: WeightedRow[]) => void;
}) => {
	const id = useId();

	return (
		<div className="btn-group">
			<button
				className="btn btn-light-bordered"
				onClick={() => {
					const newRow = {
						name: newRowName,
						frequency: "1",
					};
					if (position === "top") {
						onChange([newRow, ...rows]);
					} else {
						onChange([...rows, newRow]);
					}
				}}
			>
				Add
			</button>
			<Dropdown>
				<Dropdown.Toggle
					className="btn-light-bordered btn-light-bordered-group-left btn-light-bordered-group-right"
					variant="foo"
					id={id}
				>
					Reset
				</Dropdown.Toggle>
				<Dropdown.Menu>
					{defaultRows ? (
						<Dropdown.Item
							onClick={() => {
								onChange(defaultRows);
							}}
						>
							Default
						</Dropdown.Item>
					) : null}
					<Dropdown.Item
						onClick={() => {
							onChange([]);
						}}
					>
						Clear
					</Dropdown.Item>
					<Dropdown.Item
						onClick={() => {
							onChange(
								rows.map((row) => ({
									...row,
									frequency: "1",
								})),
							);
						}}
					>
						Set all weights to 1
					</Dropdown.Item>
				</Dropdown.Menu>
			</Dropdown>
			<PlayerBioInfoSortButton
				type={sortType}
				onClick={(field, direction) => {
					if (field === "name") {
						onChange(sortRowsByName(rows, sortType, direction));
					} else {
						onChange(
							orderBy(
								rows,
								(row) => helpers.localeParseFloat(row.frequency),
								direction,
							),
						);
					}
				}}
			/>
		</div>
	);
};

// Editable list of values with weights, with add/reset/sort controls above and below
export const WeightedRowsEditor = ({
	defaultRows,
	emptyMessage,
	nameLabel,
	newRowName,
	rows,
	sortType,
	onChange,
	onSubmit,
}: {
	// Undefined means there is no default to reset to
	defaultRows: WeightedRow[] | undefined;

	// Shown instead of the list when there are no rows
	emptyMessage?: string;

	nameLabel: string;
	newRowName: string;
	rows: WeightedRow[];

	sortType: SortType;
	onChange: (rows: WeightedRow[]) => void;
	onSubmit: (event: FormEvent) => void;
}) => {
	const percentages = getPercentages(rows.map((row) => row.frequency));

	const handleChange =
		(field: keyof WeightedRow, i: number) =>
		(event: ChangeEvent<HTMLInputElement>) => {
			onChange(
				rows.map((row, j) => {
					if (i !== j) {
						return row;
					}

					return {
						...row,
						[field]: event.target.value,
					};
				}),
			);
		};

	const controlsProps = {
		defaultRows,
		newRowName,
		rows,
		sortType,
		onChange,
	};

	return (
		<>
			<Controls {...controlsProps} position="top" />

			{rows.length > 0 ? (
				<>
					<form
						onSubmit={onSubmit}
						style={{
							maxWidth: 441,
						}}
						className="my-3"
					>
						<input type="submit" className="d-none" />
						<div className="d-flex fw-bold" style={{ marginRight: 26 }}>
							<div className="flex-grow-1">{nameLabel}</div>
							<div style={smallColStyle}>Weight</div>
							<div style={smallColStyle} className="text-end text-nowrap">
								{PERCENTAGE_HEADER}
							</div>
						</div>
						{rows.map((row, i) => (
							<div key={i} className="d-flex">
								<div className="d-flex mt-2 flex-grow-1">
									<div className="flex-grow-1">
										<input
											type="text"
											className="form-control"
											value={row.name}
											onChange={handleChange("name", i)}
										/>
									</div>
									<div style={smallColStyle}>
										<input
											type="text"
											className={clsx("form-control", {
												"is-invalid": isInvalidNumber(
													helpers.localeParseFloat(row.frequency),
												),
											})}
											value={row.frequency}
											onChange={handleChange("frequency", i)}
										/>
									</div>
									<div style={smallColStyle}>
										<PercentageText value={percentages[i]!} />
									</div>
								</div>
								<RowButton
									className="text-danger"
									onClick={() => {
										onChange(rows.filter((row2, j) => j !== i));
									}}
									title="Delete"
									icon="glyphicon-remove"
								/>
							</div>
						))}
					</form>

					<Controls {...controlsProps} position="bottom" />
				</>
			) : emptyMessage !== undefined ? (
				<div className="mt-3 text-danger">{emptyMessage}</div>
			) : null}
		</>
	);
};
