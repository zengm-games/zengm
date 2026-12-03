import { type ChangeEvent, type FormEvent, useId, useMemo } from "react";
import { Dropdown } from "react-bootstrap";
import clsx from "clsx";
import { helpers } from "../../util/helpers.ts";
import { orderBy } from "../../../common/utils.ts";
import { SortButton } from "./SortButton.tsx";
import type { PLAYER_BIO_INFO_SORT_DEFAULT } from "./PlayerBioInfo.tsx";

// A weight of 0 is allowed, it means the row is never picked
export const isInvalidWeight = (weight: number) =>
	Number.isNaN(weight) || weight < 0;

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
		return isInvalidWeight(number) ? 0 : number;
	});
	const total = Math.sumPrecise(numbers);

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

// Weights must be non-negative, and if there are any rows, at least one must be positive so something can be picked
export const validateWeights = <T extends { frequency: string }>(
	rows: T[],
	getName: (row: T) => string,
	description: string,
) => {
	let anyPositive = false;
	for (const row of rows) {
		const weight = helpers.localeParseFloat(row.frequency);
		if (isInvalidWeight(weight)) {
			throw new Error(
				`Invalid weight "${row.frequency}" for ${description} "${getName(row)}" - must be a number greater than or equal to 0.`,
			);
		}
		if (weight > 0) {
			anyPositive = true;
		}
	}

	if (rows.length > 0 && !anyPositive) {
		throw new Error(
			`At least one ${description} must have a weight greater than 0.`,
		);
	}
};

type SortDirection = "asc" | "desc";

type SortByName = (
	rows: WeightedRow[],
	direction: SortDirection,
) => WeightedRow[];

const sortByNameAlphabetically: SortByName = (rows, direction) =>
	orderBy(rows, "name", direction);

type SortProps = {
	// Undefined means the sort is not remembered
	sortStorageKey?: keyof typeof PLAYER_BIO_INFO_SORT_DEFAULT;

	// Defaults to alphabetical
	sortByName?: SortByName;
};

const Controls = ({
	defaultRows,
	nameLabel,
	newRowName,
	position,
	rows,
	sortByName = sortByNameAlphabetically,
	sortStorageKey,
	onChange,
}: {
	defaultRows: WeightedRow[] | undefined;
	nameLabel: string;
	newRowName: string;
	position: "top" | "bottom";
	rows: WeightedRow[];
	onChange: (rows: WeightedRow[]) => void;
} & SortProps) => {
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
			<SortButton
				nameField="name"
				nameLabel={nameLabel}
				storageKey={sortStorageKey}
				onClick={(field, direction) => {
					if (field === "name") {
						onChange(sortByName(rows, direction));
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
	sortByName,
	sortStorageKey,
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
	onChange: (rows: WeightedRow[]) => void;
	onSubmit: (event: FormEvent) => void;
} & SortProps) => {
	// Name lists can be long, so only recompute when a weight changes, not a name
	const weightsJson = JSON.stringify(rows.map((row) => row.frequency));
	const percentages = useMemo(
		() => getPercentages(JSON.parse(weightsJson)),
		[weightsJson],
	);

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
		nameLabel,
		newRowName,
		rows,
		sortByName,
		sortStorageKey,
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
												"is-invalid": isInvalidWeight(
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
