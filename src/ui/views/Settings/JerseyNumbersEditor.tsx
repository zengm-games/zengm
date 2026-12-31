import {
	type FormEvent,
	type SyntheticEvent,
	useMemo,
	useRef,
	useState,
} from "react";
import { orderBy } from "../../../common/utils.ts";
import { getJerseyNumberWeightsForPos } from "../../../common/jerseyNumbers.ts";
import fastDeepEqual from "fast-deep-equal";
import type {
	JerseyNumbers,
	JerseyNumberWeights,
} from "../../../common/types.ts";
import {
	LEAGUE_DATABASE_VERSION,
	NOT_REAL_POSITIONS,
	POSITIONS,
} from "../../../common/constants.ts";
import { helpers } from "../../util/helpers.ts";
import { showNotification } from "../../util/showNotification.ts";
import { toWorker } from "../../util/toWorker.ts";
import { downloadFile } from "../../util/downloadFile.ts";
import { confirm } from "../../util/confirm.tsx";
import { Modal } from "../../components/Modal.tsx";
import { ImportFileButton } from "../../components/ImportFileButton.tsx";
import { godModeRequiredMessage } from "./SettingsFormOptions.tsx";
import {
	validateWeights,
	type WeightedRow,
	WeightedRowsEditor,
} from "./WeightedRowsEditor.tsx";
import { ButtonWithTitle } from "../../components/ButtonWithTitle.tsx";

type JerseyNumbersState = {
	default: WeightedRow[];

	// undefined means the position uses the default numbers
	positions: Record<string, WeightedRow[] | undefined>;
};

const DEFAULT_KEY = "default";

const isNumeric = (name: string) => /^\d+$/.test(name);

// Numerically with "00" before "0", followed by any non-numeric names
const sortJerseyNumberRows = (rows: WeightedRow[], direction: "asc" | "desc") =>
	orderBy(
		rows,
		[
			(row) => (isNumeric(row.name) ? 0 : 1),
			(row) => (isNumeric(row.name) ? Number(row.name) : 0),
			(row) => row.name.length,
			"name",
		],
		[direction, direction, direction === "asc" ? "desc" : "asc", direction],
	);

const weightsToRows = (weights: JerseyNumberWeights) =>
	sortJerseyNumberRows(
		Object.entries(weights).map(([name, frequency]) => ({
			name,
			frequency: String(frequency),
		})),
		"asc",
	);

// Positions players can have, plus any others that have numbers in the setting (like from an imported file)
const getPositions = (jerseyNumbers: JerseyNumbers) => {
	const positions: string[] = POSITIONS.filter(
		(pos) => !NOT_REAL_POSITIONS.has(pos),
	);
	for (const pos of Object.keys(jerseyNumbers.positions ?? {})) {
		if (!positions.includes(pos)) {
			positions.push(pos);
		}
	}
	return positions;
};

// The built-in numbers, which are used when the setting is undefined

const formatState = (
	jerseyNumbers: JerseyNumbers | undefined,
	defaults: JerseyNumbers,
): JerseyNumbersState => {
	const source = jerseyNumbers ?? defaults;

	const positions: JerseyNumbersState["positions"] = {};
	for (const pos of getPositions(source)) {
		const weights = source.positions?.[pos];
		positions[pos] = weights ? weightsToRows(weights) : undefined;
	}

	return {
		default: weightsToRows(source.default),
		positions,
	};
};

const rowsToWeights = (rows: WeightedRow[], description: string) => {
	if (rows.length === 0) {
		throw new Error(`${description} must have at least one number.`);
	}

	validateWeights(rows, (row) => row.name, `${description} number`);

	const weights: JerseyNumberWeights = {};
	for (const row of rows) {
		const name = row.name.trim();
		if (name === "") {
			throw new Error(`${description} has a blank number.`);
		}
		if (Object.hasOwn(weights, name)) {
			throw new Error(
				`${description} has the number "${name}" more than once.`,
			);
		}

		weights[name] = helpers.localeParseFloat(row.frequency);
	}
	return weights;
};

const parseAndValidate = (state: JerseyNumbersState): JerseyNumbers => {
	const output: JerseyNumbers = {
		default: rowsToWeights(state.default, "Default"),
	};

	const positions: Record<string, JerseyNumberWeights> = {};
	for (const [pos, rows] of Object.entries(state.positions)) {
		if (rows) {
			positions[pos] = rowsToWeights(rows, pos);
		}
	}
	if (Object.keys(positions).length > 0) {
		output.positions = positions;
	}

	return output;
};

// Store undefined rather than a copy of the defaults, so leagues get any future improvements to the defaults
const pruneDefaults = (jerseyNumbers: JerseyNumbers, defaults: JerseyNumbers) =>
	fastDeepEqual(jerseyNumbers, defaults) ? undefined : jerseyNumbers;

const getDefaultRows = (key: string, defaults: JerseyNumbers) => {
	return weightsToRows(
		key === DEFAULT_KEY
			? defaults.default
			: getJerseyNumberWeightsForPos(defaults, key),
	);
};

const AddRangeForm = ({
	onAdd,
}: {
	onAdd: (min: number, max: number) => void;
}) => {
	const [min, setMin] = useState("");
	const [max, setMax] = useState("");

	const minNumber = Number.parseInt(min);
	const maxNumber = Number.parseInt(max);
	const valid =
		!Number.isNaN(minNumber) &&
		!Number.isNaN(maxNumber) &&
		minNumber >= 0 &&
		minNumber <= maxNumber;

	const handleSubmit = (event: FormEvent) => {
		event.preventDefault();

		// Don't submit parent form
		event.stopPropagation();

		if (valid) {
			onAdd(minNumber, maxNumber);
		}
	};

	const inputStyle = { width: 70 };

	return (
		<form className="d-flex align-items-center gap-2" onSubmit={handleSubmit}>
			Add numbers from
			<input
				type="text"
				inputMode="numeric"
				className="form-control"
				style={inputStyle}
				value={min}
				onChange={(event) => {
					setMin(event.target.value);
				}}
			/>
			to
			<input
				type="text"
				inputMode="numeric"
				className="form-control"
				style={inputStyle}
				value={max}
				onChange={(event) => {
					setMax(event.target.value);
				}}
			/>
			<button type="submit" className="btn btn-secondary" disabled={!valid}>
				Add
			</button>
		</form>
	);
};

const JerseyNumbersModal = ({
	defaults,
	defaultValue,
	show,
	onChange,
	onHide,
}: {
	defaults: JerseyNumbers;
	defaultValue: JerseyNumbers | undefined;
	show: boolean;
	onChange: (jerseyNumbers: JerseyNumbers | undefined) => void;
	onHide: () => void;
}) => {
	const [state, setStateRaw] = useState(() =>
		formatState(defaultValue, defaults),
	);
	const [dirty, setDirty] = useState(false);
	const lastSavedState = useRef<JerseyNumbersState | undefined>(undefined);
	const [selected, setSelected] = useState(DEFAULT_KEY);
	const [importErrorMessage, setImportErrorMessage] = useState<
		string | undefined
	>();

	const setState = (
		value:
			| JerseyNumbersState
			| ((state: JerseyNumbersState) => JerseyNumbersState),
	) => {
		setStateRaw(value);
		setDirty(true);
	};

	// Only needed for Reset > Default, so don't rebuild it on every keystroke
	const defaultRows = useMemo(
		() => getDefaultRows(selected, defaults),
		[selected, defaults],
	);

	const selectedRows =
		selected === DEFAULT_KEY ? state.default : state.positions[selected];

	// rows undefined means the position uses the default numbers, which is only possible for positions, not the default itself
	const setSelectedRows = (rows: WeightedRow[] | undefined) => {
		setState((state) => {
			if (selected === DEFAULT_KEY) {
				return rows
					? {
							...state,
							default: rows,
						}
					: state;
			}

			return {
				...state,
				positions: {
					...state.positions,
					[selected]: rows,
				},
			};
		});
	};

	const handleCancel = async () => {
		if (dirty) {
			const result = await confirm(
				"Are you sure you want to discard your changes?",
				{
					okText: "Discard",
					cancelText: "Cancel",
				},
			);
			if (!result) {
				return;
			}

			// Reset for next time
			setStateRaw(
				lastSavedState.current ?? formatState(defaultValue, defaults),
			);
			setDirty(false);
		}

		setImportErrorMessage(undefined);
		onHide();
	};

	// Shows an error and returns undefined if the state is invalid
	const tryParse = () => {
		try {
			return parseAndValidate(state);
		} catch (error) {
			showNotification({
				type: "error",
				text: error.message,
				persistent: true,
			});
		}
	};

	const handleSave = (event: SyntheticEvent) => {
		event.preventDefault();

		// Don't submit parent form
		event.stopPropagation();

		const parsed = tryParse();
		if (!parsed) {
			return;
		}

		// Save for next time
		lastSavedState.current = state;
		setDirty(false);

		setImportErrorMessage(undefined);
		onHide();

		onChange(pruneDefaults(parsed, defaults));
	};

	const handleExport = () => {
		const parsed = tryParse();
		if (!parsed) {
			return;
		}

		downloadFile(
			"jerseyNumbers.json",
			JSON.stringify(
				{
					version: LEAGUE_DATABASE_VERSION,
					gameAttributes: { jerseyNumbers: parsed },
				},
				undefined,
				2,
			),
			"application/json",
		);
	};

	const handleImport = async (file: File) => {
		setImportErrorMessage(undefined);

		try {
			const { basicInfo } = await toWorker("leagueFileUpload", "initialCheck", {
				file,
			});

			if (basicInfo.gameAttributes) {
				// Missing jerseyNumbers means the file uses the defaults
				const newState = formatState(
					basicInfo.gameAttributes.jerseyNumbers,
					defaults,
				);
				setState(newState);
				if (
					selected !== DEFAULT_KEY &&
					!Object.hasOwn(newState.positions, selected)
				) {
					setSelected(DEFAULT_KEY);
				}
			} else {
				setImportErrorMessage("League file does not contain any settings.");
			}
		} catch (error) {
			setImportErrorMessage(error.message);
		}
	};

	const handleResetAll = () => {
		setState(formatState(undefined, defaults));
	};

	return (
		<Modal show={show} onHide={handleCancel} scrollable>
			<Modal.Header closeButton>
				<Modal.Title>Jersey Numbers</Modal.Title>
			</Modal.Header>
			<Modal.Body>
				{/* Stays on one line as long as possible. The select grows to fit its text when there's room, otherwise it truncates it (like "QB (same as default)"), and only wraps if it can't fit its minimum width */}
				<div className="d-flex flex-wrap gap-2 justify-content-between mb-3">
					<select
						className="form-select"
						style={{ flex: "1 1 0", minWidth: "6rem", maxWidth: "max-content" }}
						value={selected}
						onChange={(event) => {
							setSelected(event.target.value);
						}}
					>
						<option value={DEFAULT_KEY}>Default</option>
						{Object.entries(state.positions).map(([pos, rows]) => (
							<option key={pos} value={pos}>
								{pos}
								{rows ? "" : " (same as default)"}
							</option>
						))}
					</select>
					<div className="btn-group flex-shrink-0">
						<ImportFileButton
							accept=".json,.gz,application/json,application/gzip"
							label="Import all"
							variant="light-bordered"
							withFile={handleImport}
						/>
						<button className="btn btn-light-bordered" onClick={handleExport}>
							Export all
						</button>
						<button className="btn btn-light-bordered" onClick={handleResetAll}>
							Reset all
						</button>
					</div>
				</div>

				{importErrorMessage ? (
					<div className="text-danger mb-3">{importErrorMessage}</div>
				) : null}

				{selected === DEFAULT_KEY ? (
					<p className="text-body-secondary">
						"Default" is used for positions that do not have their own numbers,
						and as a fallback when all of a position's numbers are taken.
					</p>
				) : (
					<div className="form-check mb-3">
						<input
							className="form-check-input"
							type="checkbox"
							id="jersey-numbers-same-as-default"
							checked={!selectedRows}
							onChange={() => {
								setSelectedRows(selectedRows ? undefined : [...state.default]);
							}}
						/>
						<label
							className="form-check-label"
							htmlFor="jersey-numbers-same-as-default"
						>
							Same as default
						</label>
					</div>
				)}

				{selectedRows ? (
					<>
						<div className="mb-3">
							<AddRangeForm
								onAdd={(min, max) => {
									const existing = new Set(selectedRows.map((row) => row.name));
									const newRows = [];
									for (let i = min; i <= max; i++) {
										if (!existing.has(String(i))) {
											newRows.push({
												name: String(i),
												frequency: "1",
											});
										}
									}
									setSelectedRows(
										sortJerseyNumberRows([...selectedRows, ...newRows], "asc"),
									);
								}}
							/>
						</div>
						<WeightedRowsEditor
							defaultRows={defaultRows}
							emptyMessage="You must define at least one number."
							nameLabel="Number"
							newRowName=""
							rows={selectedRows}
							sortByName={sortJerseyNumberRows}
							onChange={setSelectedRows}
							onSubmit={handleSave}
						/>
					</>
				) : null}
			</Modal.Body>
			<Modal.Footer>
				<button className="btn btn-secondary" onClick={handleCancel}>
					Cancel
				</button>
				<button className="btn btn-primary" onClick={handleSave}>
					Save
				</button>
			</Modal.Footer>
		</Modal>
	);
};

export const JerseyNumbersEditor = ({
	defaultValue,
	disabled,
	godModeRequired,
	onChange,
}: {
	defaultValue: JerseyNumbers | undefined;
	disabled: boolean;
	godModeRequired?: "always" | "existingLeagueOnly";
	onChange: (jerseyNumbers: JerseyNumbers | undefined) => void;
}) => {
	const [show, setShow] = useState(false);
	const [defaults, setJerseyNumbers] = useState<JerseyNumbers | undefined>();

	const handleShow = async () => {
		if (!defaults) {
			setJerseyNumbers(
				await toWorker("main", "getDefaultJerseyNumbers", undefined),
			);
		}

		setShow(true);
	};

	const title = disabled ? godModeRequiredMessage(godModeRequired) : undefined;

	return (
		<>
			<ButtonWithTitle
				className="btn btn-secondary"
				type="button"
				disabled={disabled}
				title={title}
				onClick={handleShow}
			>
				Customize
			</ButtonWithTitle>

			{defaults ? (
				<JerseyNumbersModal
					defaults={defaults}
					defaultValue={defaultValue}
					show={show}
					onChange={onChange}
					onHide={() => {
						setShow(false);
					}}
				/>
			) : null}
		</>
	);
};
