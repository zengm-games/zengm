import { useEffect, useRef, useState } from "react";
import useTitleBar from "../hooks/useTitleBar.tsx";
import { toWorker } from "../util/toWorker.ts";
import { helpers } from "../util/helpers.ts";
import type { View } from "../../common/types.ts";
import {
	ACTION_LABELS,
	ROLE_LABELS,
	ZONE_LABELS,
	defaultTeamTactics,
	normalizeTeamTactics,
	parseTacticBoardDrawings,
	type PlayAction,
	type PlaySet,
	type PlayerRole,
	type TacticsRuleInput,
	type TeamTactics,
} from "../../common/tactics.ts";

const Slider = ({
	label,
	value,
	min = 0,
	max = 100,
	step = 1,
	display,
	hint,
	onChange,
}: {
	label: string;
	value: number;
	min?: number;
	max?: number;
	step?: number;
	display?: (value: number) => string;
	hint?: string;
	onChange: (value: number) => void;
}) => (
	<div className="mb-3">
		<div className="d-flex justify-content-between">
			<label className="form-label mb-1">{label}</label>
			<span className="text-body-secondary">
				{display ? display(value) : value}
			</span>
		</div>
		<input
			type="range"
			className="form-range"
			min={min}
			max={max}
			step={step}
			value={value}
			onChange={(event) => onChange(Number(event.currentTarget.value))}
		/>
		{hint ? <div className="form-text mt-0">{hint}</div> : null}
	</div>
);

const Tactics = (props: View<"tactics">) => {
	useTitleBar({ title: "Tactics" });
	const [tactics, setTactics] = useState<TeamTactics>(() =>
		normalizeTeamTactics(props.tactics),
	);
	const [newSet, setNewSet] = useState<{
		name: string;
		action: PlayAction;
		zone: string;
		handlerPid: string;
		screenerPid: string;
	}>({
		name: "",
		action: "pickAndRoll",
		zone: "atRim",
		handlerPid: "",
		screenerPid: "",
	});
	const [newRule, setNewRule] = useState({
		periodFrom: "1",
		periodTo: "4",
		situation: "any",
		setChoice: "",
		zone: "",
		coverage: "",
		tempo: "",
	});
	const [boardText, setBoardText] = useState("");
	const [boardMessage, setBoardMessage] = useState<{
		type: "ok" | "error";
		text: string;
	} | null>(null);
	const timer = useRef<number | undefined>(undefined);

	useEffect(() => {
		setTactics(normalizeTeamTactics(props.tactics));
	}, [props.tactics]);

	useEffect(
		() => () => {
			if (timer.current !== undefined) {
				window.clearTimeout(timer.current);
			}
		},
		[],
	);

	const persist = (next: TeamTactics) => {
		if (timer.current !== undefined) {
			window.clearTimeout(timer.current);
		}
		timer.current = window.setTimeout(() => {
			void toWorker("main", "updateTeamTactics", {
				tid: props.tid,
				tactics: next,
			});
		}, 250);
	};

	const update = (mutator: (draft: TeamTactics) => void) => {
		setTactics((current) => {
			const next = structuredClone(current);
			mutator(next);
			persist(next);
			return next;
		});
	};

	const offense = tactics.offense!;
	const defense = tactics.defense!;
	const shotProfile = offense.shotProfile!;
	const coverage = defense.coverage!;
	const roles = offense.roles ?? {};

	const presetNames = new Set<string>(props.presets.map((p) => p.name));
	for (const set of offense.playbook ?? []) {
		presetNames.add(set.name);
	}
	const allSetNames = Array.from(presetNames);
	const activeSet = offense.activeSet ?? "";
	const clutchSet = offense.clutchSet ?? "";
	const clutchZone = offense.clutchZone ?? "";
	const clutchCoverage = defense.clutchCoverage;
	const playbook = offense.playbook ?? [];
	const drawings = tactics.drawings ?? [];
	const plans = tactics.plans ?? [];
	const describeRule = (rule: TacticsRuleInput): string => {
		const parts: string[] = [];
		const when = rule.when ?? {};
		const min = when.periodMin ?? 1;
		const max = when.periodMax ?? 99;
		parts.push(
			max >= 99 ? `P${min}+` : `P${min}${max === min ? "" : `–${max}`}`,
		);
		if ((when.scoreDiffMin ?? -999) > 0) {
			parts.push("leading");
		} else if ((when.scoreDiffMax ?? 999) < 0) {
			parts.push("trailing");
		} else if (
			(when.scoreDiffMin ?? -999) >= -5 &&
			(when.scoreDiffMax ?? 999) <= 5
		) {
			parts.push("close");
		}
		const off = rule.offense;
		if (off) {
			if (Object.hasOwn(off, "activeSet")) {
				parts.push(off.activeSet ? `set ${off.activeSet}` : "no set");
			}
			if (off.zone) {
				parts.push(`zone ${ZONE_LABELS[off.zone]}`);
			}
			if (off.tempo !== undefined) {
				parts.push(`tempo ${off.tempo}`);
			}
		}
		const cov = rule.defense?.coverage;
		if (cov) {
			const primary =
				(cov.drop ?? 0) >= (cov.switch ?? 0) &&
				(cov.drop ?? 0) >= (cov.ice ?? 0)
					? "drop"
					: (cov.switch ?? 0) >= (cov.ice ?? 0)
						? "switch"
						: "ice";
			parts.push(`defense ${primary}`);
		}
		return parts.join(" · ");
	};

	const importBoardJson = (text: string) => {
		const parsed = parseTacticBoardDrawings(text);
		if (!parsed.ok) {
			setBoardMessage({ type: "error", text: parsed.error });
			return;
		}
		update((draft) => {
			draft.drawings = parsed.drawings;
		});
		setBoardMessage({
			type: "ok",
			text: `Imported ${parsed.drawings.length} drawing(s)${
				parsed.name ? ` from "${parsed.name}"` : ""
			}.`,
		});
		setBoardText("");
	};

	return (
		<>
			<div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
				<div>
					<h2 className="mb-1">{props.name} Tactics</h2>
					<p className="text-body-secondary mb-0">
						Applied by the 2D game engine (zengm2d). Neutral settings reproduce
						the default engine behavior.
					</p>
				</div>
				<div className="d-flex gap-2">
					<button
						type="button"
						className="btn btn-primary btn-sm"
						onClick={() => {
							const next = normalizeTeamTactics(props.suggested);
							setTactics(next);
							persist(next);
						}}
					>
						Auto from roster
					</button>
					<button
						type="button"
						className="btn btn-outline-secondary btn-sm"
						onClick={() => {
							const next = defaultTeamTactics();
							setTactics(next);
							persist(next);
						}}
					>
						Reset to neutral
					</button>
				</div>
			</div>

			{props.engineMode === "off" ? (
				<div className="alert alert-warning">
					The 2D game engine (zengm2d) is currently off: these tactics are
					saved, but only affect games once the 2D engine is enabled in League
					Settings.
				</div>
			) : null}

			<div className="row">
				<div className="col-lg-6">
					<div className="card mb-3">
						<div className="card-header">Offense</div>
						<div className="card-body">
							<Slider
								label="Tempo"
								value={offense.tempo ?? 50}
								display={(v) =>
									v === 50
										? "Balanced"
										: v > 50
											? `Fast +${v - 50}`
											: `Slow ${v - 50}`
								}
								hint="Higher = earlier shots, more possessions."
								onChange={(value) =>
									update((draft) => {
										draft.offense!.tempo = value;
									})
								}
							/>
							<Slider
								label="Pick-and-roll rate"
								value={offense.pickAndRollRate ?? 50}
								display={(v) => `${v}%`}
								onChange={(value) =>
									update((draft) => {
										draft.offense!.pickAndRollRate = value;
									})
								}
							/>
							<Slider
								label="Transition"
								value={offense.transition ?? 50}
								display={(v) => `${v}%`}
								hint="How much the team hunts transition against weak defenses."
								onChange={(value) =>
									update((draft) => {
										draft.offense!.transition = value;
									})
								}
							/>
							<Slider
								label="Ball movement"
								value={offense.ballMovement ?? 50}
								display={(v) => `${v}%`}
								hint="Higher = more passes before shooting."
								onChange={(value) =>
									update((draft) => {
										draft.offense!.ballMovement = value;
									})
								}
							/>
							<label className="form-label">Active set</label>
							<label className="form-label">Active set</label>
							<select
								className="form-select mb-3"
								value={activeSet}
								onChange={(event) =>
									update((draft) => {
										draft.offense!.activeSet =
											event.currentTarget.value || null;
									})
								}
							>
								<option value="">None (adaptive plan)</option>
								{allSetNames.map((name) => (
									<option key={name} value={name}>
										{name}
									</option>
								))}
							</select>
							<label className="form-label">Clutch set (last 2 minutes)</label>
							<select
								className="form-select mb-3"
								value={clutchSet}
								onChange={(event) =>
									update((draft) => {
										draft.offense!.clutchSet =
											event.currentTarget.value || null;
									})
								}
							>
								<option value="">Same as active set</option>
								{allSetNames.map((name) => (
									<option key={name} value={name}>
										{name}
									</option>
								))}
							</select>
							<label className="form-label">Clutch shot zone</label>
							<select
								className="form-select mb-3"
								value={clutchZone}
								onChange={(event) =>
									update((draft) => {
										draft.offense!.clutchZone =
											(event.currentTarget.value as keyof typeof ZONE_LABELS) ||
											null;
									})
								}
							>
								<option value="">No extra bias</option>
								{Object.entries(ZONE_LABELS).map(([zone, label]) => (
									<option key={zone} value={zone}>
										{label}
									</option>
								))}
							</select>
							<div className="row">
								{Object.entries(ZONE_LABELS).map(([zone, label]) => (
									<div className="col-sm-6" key={zone}>
										<Slider
											label={label}
											value={shotProfile[zone as keyof typeof shotProfile] ?? 1}
											min={0.25}
											max={2.5}
											step={0.05}
											display={(v) => `${v.toFixed(2)}×`}
											onChange={(value) =>
												update((draft) => {
													(
														draft.offense!.shotProfile as Record<string, number>
													)[zone] = value;
												})
											}
										/>
									</div>
								))}
							</div>
							<p className="form-text mb-0">
								1.00× is neutral for each shot zone.
							</p>
						</div>
					</div>

					<div className="card mb-3">
						<div className="card-header">Player roles</div>
						<div className="card-body">
							<div className="table-responsive">
								<table className="table table-sm align-middle mb-0">
									<thead>
										<tr>
											<th>Player</th>
											<th>Pos</th>
											<th>Ovr</th>
											<th>Role</th>
										</tr>
									</thead>
									<tbody>
										{props.players.map((p) => (
											<tr key={p.pid}>
												<td>{p.name}</td>
												<td>{p.pos}</td>
												<td>{p.ovr}</td>
												<td>
													<select
														className="form-select form-select-sm"
														value={roles[String(p.pid)] ?? ""}
														onChange={(event) => {
															const value = event.currentTarget.value as
																| PlayerRole
																| "";
															update((draft) => {
																const nextRoles = {
																	...(draft.offense!.roles ?? {}),
																};
																if (value === "") {
																	delete nextRoles[String(p.pid)];
																} else {
																	nextRoles[String(p.pid)] = value;
																}
																draft.offense!.roles = nextRoles;
															});
														}}
													>
														<option value="">None</option>
														{props.roles.map((role) => (
															<option key={role} value={role}>
																{ROLE_LABELS[role as PlayerRole]}
															</option>
														))}
													</select>
												</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
						</div>
					</div>

					<div className="card mb-3">
						<div className="card-header">Playbook</div>
						<div className="card-body">
							{props.presets.length > 0 ? (
								<p className="text-body-secondary small">
									Built-in sets:{" "}
									{props.presets
										.map((p) => `${p.name} (${ACTION_LABELS[p.action]})`)
										.join(", ")}
								</p>
							) : null}
							{playbook.length === 0 ? (
								<p className="text-body-secondary mb-2">
									No custom sets yet. Add a named set below, then select it as
									active or clutch set.
								</p>
							) : (
								<div className="table-responsive mb-2">
									<table className="table table-sm align-middle mb-0">
										<thead>
											<tr>
												<th>Set</th>
												<th>Action</th>
												<th>Zone</th>
												<th>Handler</th>
												<th>Screener</th>
												<th />
											</tr>
										</thead>
										<tbody>
											{playbook.map((set) => {
												const playerName = (pid?: number) =>
													props.players.find((p) => p.pid === pid)?.name ?? "—";
												return (
													<tr key={set.name}>
														<td>{set.name}</td>
														<td>{ACTION_LABELS[set.action]}</td>
														<td>{set.zone ? ZONE_LABELS[set.zone] : "—"}</td>
														<td>{playerName(set.handlerPid)}</td>
														<td>{playerName(set.screenerPid)}</td>
														<td>
															<button
																type="button"
																className="btn btn-outline-danger btn-sm"
																onClick={() =>
																	update((draft) => {
																		const off = draft.offense!;
																		off.playbook = (off.playbook ?? []).filter(
																			(s) => s.name !== set.name,
																		);
																		if (off.activeSet === set.name) {
																			off.activeSet = null;
																		}
																		if (off.clutchSet === set.name) {
																			off.clutchSet = null;
																		}
																	})
																}
															>
																Remove
															</button>
														</td>
													</tr>
												);
											})}
										</tbody>
									</table>
								</div>
							)}
							<div className="row g-2 align-items-end">
								<div className="col-sm-4">
									<label className="form-label small mb-1">Name</label>
									<input
										className="form-control form-control-sm"
										value={newSet.name}
										maxLength={32}
										placeholder="e.g. Spain PnR"
										onChange={(event) =>
											setNewSet((s) => ({
												...s,
												name: event.currentTarget.value,
											}))
										}
									/>
								</div>
								<div className="col-sm-3">
									<label className="form-label small mb-1">Action</label>
									<select
										className="form-select form-select-sm"
										value={newSet.action}
										onChange={(event) =>
											setNewSet((s) => ({
												...s,
												action: event.currentTarget.value as PlayAction,
											}))
										}
									>
										{(Object.keys(ACTION_LABELS) as PlayAction[]).map(
											(action) => (
												<option key={action} value={action}>
													{ACTION_LABELS[action]}
												</option>
											),
										)}
									</select>
								</div>
								<div className="col-sm-2">
									<label className="form-label small mb-1">Zone</label>
									<select
										className="form-select form-select-sm"
										value={newSet.zone}
										onChange={(event) =>
											setNewSet((s) => ({
												...s,
												zone: event.currentTarget.value,
											}))
										}
									>
										<option value="">—</option>
										{Object.entries(ZONE_LABELS).map(([zone, label]) => (
											<option key={zone} value={zone}>
												{label}
											</option>
										))}
									</select>
								</div>
								<div className="col-sm-3">
									<label className="form-label small mb-1">Handler</label>
									<select
										className="form-select form-select-sm"
										value={newSet.handlerPid}
										onChange={(event) =>
											setNewSet((s) => ({
												...s,
												handlerPid: event.currentTarget.value,
											}))
										}
									>
										<option value="">Automatic</option>
										{props.players.map((p) => (
											<option key={p.pid} value={p.pid}>
												{p.name}
											</option>
										))}
									</select>
								</div>
								<div className="col-sm-3">
									<label className="form-label small mb-1">Screener</label>
									<select
										className="form-select form-select-sm"
										value={newSet.screenerPid}
										onChange={(event) =>
											setNewSet((s) => ({
												...s,
												screenerPid: event.currentTarget.value,
											}))
										}
									>
										<option value="">Automatic</option>
										{props.players.map((p) => (
											<option key={p.pid} value={p.pid}>
												{p.name}
											</option>
										))}
									</select>
								</div>
								<div className="col-sm-3">
									<button
										type="button"
										className="btn btn-primary btn-sm"
										disabled={
											newSet.name.trim().length === 0 ||
											allSetNames.includes(newSet.name.trim())
										}
										onClick={() => {
											const set: PlaySet = {
												name: newSet.name.trim(),
												action: newSet.action,
												...(newSet.zone
													? { zone: newSet.zone as keyof typeof ZONE_LABELS }
													: {}),
												...(newSet.handlerPid
													? { handlerPid: Number(newSet.handlerPid) }
													: {}),
												...(newSet.screenerPid
													? { screenerPid: Number(newSet.screenerPid) }
													: {}),
											};
											update((draft) => {
												draft.offense!.playbook = [
													...(draft.offense!.playbook ?? []),
													set,
												];
											});
											setNewSet({
												name: "",
												action: "pickAndRoll",
												zone: "atRim",
												handlerPid: "",
												screenerPid: "",
											});
										}}
									>
										Add set
									</button>
								</div>
							</div>
						</div>
					</div>

					<div className="card mb-3">
						<div className="card-header">Match plan (period / score rules)</div>
						<div className="card-body">
							<p className="text-body-secondary small mb-2">
								Rules are evaluated at every possession in order; the last
								matching rule wins. Clutch settings still take priority in the
								last 2 minutes.
							</p>
							{plans.length === 0 ? (
								<p className="text-body-secondary mb-2">No rules yet.</p>
							) : (
								<ul className="list-group mb-3">
									{plans.map((rule, index) => (
										<li
											key={index}
											className="list-group-item d-flex justify-content-between align-items-center"
										>
											<span>{describeRule(rule)}</span>
											<button
												type="button"
												className="btn btn-outline-danger btn-sm"
												onClick={() =>
													update((draft) => {
														draft.plans = (draft.plans ?? []).filter(
															(_, i) => i !== index,
														);
													})
												}
											>
												Remove
											</button>
										</li>
									))}
								</ul>
							)}
							<div className="row g-2 align-items-end">
								<div className="col-6 col-sm-2">
									<label className="form-label small mb-1">From P</label>
									<input
										type="number"
										min={1}
										max={99}
										className="form-control form-control-sm"
										value={newRule.periodFrom}
										onChange={(event) =>
											setNewRule((r) => ({
												...r,
												periodFrom: event.currentTarget.value,
											}))
										}
									/>
								</div>
								<div className="col-6 col-sm-2">
									<label className="form-label small mb-1">To P</label>
									<input
										type="number"
										min={1}
										max={99}
										className="form-control form-control-sm"
										value={newRule.periodTo}
										onChange={(event) =>
											setNewRule((r) => ({
												...r,
												periodTo: event.currentTarget.value,
											}))
										}
									/>
								</div>
								<div className="col-sm-3">
									<label className="form-label small mb-1">Situation</label>
									<select
										className="form-select form-select-sm"
										value={newRule.situation}
										onChange={(event) =>
											setNewRule((r) => ({
												...r,
												situation: event.currentTarget.value,
											}))
										}
									>
										<option value="any">Any score</option>
										<option value="leading">Leading</option>
										<option value="trailing">Trailing</option>
										<option value="close">Close (≤5)</option>
									</select>
								</div>
								<div className="col-sm-5">
									<label className="form-label small mb-1">Offensive set</label>
									<select
										className="form-select form-select-sm"
										value={newRule.setChoice}
										onChange={(event) =>
											setNewRule((r) => ({
												...r,
												setChoice: event.currentTarget.value,
											}))
										}
									>
										<option value="">Keep current</option>
										<option value="__none__">No set (adaptive)</option>
										{allSetNames.map((name) => (
											<option key={name} value={name}>
												{name}
											</option>
										))}
									</select>
								</div>
								<div className="col-6 col-sm-3">
									<label className="form-label small mb-1">Shot zone</label>
									<select
										className="form-select form-select-sm"
										value={newRule.zone}
										onChange={(event) =>
											setNewRule((r) => ({
												...r,
												zone: event.currentTarget.value,
											}))
										}
									>
										<option value="">Keep current</option>
										{Object.entries(ZONE_LABELS).map(([zone, label]) => (
											<option key={zone} value={zone}>
												{label}
											</option>
										))}
									</select>
								</div>
								<div className="col-6 col-sm-3">
									<label className="form-label small mb-1">Defense</label>
									<select
										className="form-select form-select-sm"
										value={newRule.coverage}
										onChange={(event) =>
											setNewRule((r) => ({
												...r,
												coverage: event.currentTarget.value,
											}))
										}
									>
										<option value="">Keep current</option>
										<option value="drop">Drop priority</option>
										<option value="switch">Switch priority</option>
										<option value="ice">Ice priority</option>
									</select>
								</div>
								<div className="col-6 col-sm-2">
									<label className="form-label small mb-1">Tempo</label>
									<input
										type="number"
										min={0}
										max={100}
										placeholder="Keep"
										className="form-control form-control-sm"
										value={newRule.tempo}
										onChange={(event) =>
											setNewRule((r) => ({
												...r,
												tempo: event.currentTarget.value,
											}))
										}
									/>
								</div>
								<div className="col-6 col-sm-2">
									<button
										type="button"
										className="btn btn-primary btn-sm w-100"
										disabled={
											!newRule.setChoice &&
											!newRule.zone &&
											!newRule.coverage &&
											newRule.tempo === ""
										}
										onClick={() => {
											const periodMin = Math.max(
												1,
												Math.round(Number(newRule.periodFrom) || 1),
											);
											const periodMax = Math.max(
												periodMin,
												Math.round(Number(newRule.periodTo) || 4),
											);
											const rule: TacticsRuleInput = {
												when: {
													periodMin,
													periodMax,
													...(newRule.situation === "leading"
														? { scoreDiffMin: 1 }
														: newRule.situation === "trailing"
															? { scoreDiffMax: -1 }
															: newRule.situation === "close"
																? { scoreDiffMin: -5, scoreDiffMax: 5 }
																: {}),
												},
												offense: {},
											};
											if (newRule.setChoice) {
												rule.offense!.activeSet =
													newRule.setChoice === "__none__"
														? null
														: newRule.setChoice;
											}
											if (newRule.zone) {
												rule.offense!.zone =
													newRule.zone as keyof typeof ZONE_LABELS;
											}
											if (newRule.tempo !== "") {
												const tempo = Number(newRule.tempo);
												if (Number.isFinite(tempo)) {
													rule.offense!.tempo = Math.max(
														0,
														Math.min(100, tempo),
													);
												}
											}
											if (newRule.coverage) {
												rule.defense = {
													coverage:
														newRule.coverage === "drop"
															? { drop: 100, switch: 1, ice: 1 }
															: newRule.coverage === "switch"
																? { drop: 1, switch: 100, ice: 1 }
																: { drop: 1, switch: 1, ice: 100 },
												};
											}
											update((draft) => {
												draft.plans = [...(draft.plans ?? []), rule];
											});
											setNewRule({
												periodFrom: "1",
												periodTo: "4",
												situation: "any",
												setChoice: "",
												zone: "",
												coverage: "",
												tempo: "",
											});
										}}
									>
										Add rule
									</button>
								</div>
							</div>
						</div>
					</div>
				</div>

				<div className="col-lg-6">
					<div className="card mb-3">
						<div className="card-header">Defense</div>
						<div className="card-body">
							<p className="text-body-secondary">
								Pick-and-roll coverage priorities (relative weights).
							</p>
							<Slider
								label="Drop coverage"
								value={coverage.drop ?? 50}
								display={(v) => `${v}%`}
								onChange={(value) =>
									update((draft) => {
										draft.defense!.coverage!.drop = value;
									})
								}
							/>
							<Slider
								label="Switch coverage"
								value={coverage.switch ?? 50}
								display={(v) => `${v}%`}
								onChange={(value) =>
									update((draft) => {
										draft.defense!.coverage!.switch = value;
									})
								}
							/>
							<Slider
								label="Ice coverage"
								value={coverage.ice ?? 50}
								display={(v) => `${v}%`}
								hint="Only on side ball screens."
								onChange={(value) =>
									update((draft) => {
										draft.defense!.coverage!.ice = value;
									})
								}
							/>
							<Slider
								label="Help depth"
								value={defense.helpDepth ?? 50}
								display={(v) => `${v}%`}
								hint="Higher = defenders sag further off the ball."
								onChange={(value) =>
									update((draft) => {
										draft.defense!.helpDepth = value;
									})
								}
							/>
							<Slider
								label="On-ball pressure"
								value={defense.pressure ?? 50}
								display={(v) => `${v}%`}
								hint="Higher = tighter deny and closeouts."
								onChange={(value) =>
									update((draft) => {
										draft.defense!.pressure = value;
									})
								}
							/>
							<label className="form-label">Stopper</label>
							<select
								className="form-select"
								value={defense.stopperPid ?? ""}
								onChange={(event) => {
									const value = event.currentTarget.value;
									update((draft) => {
										if (value === "") {
											delete draft.defense!.stopperPid;
										} else {
											draft.defense!.stopperPid = Number(value);
										}
									});
								}}
							>
								<option value="">Automatic matchups</option>
								{props.players.map((p) => (
									<option key={p.pid} value={p.pid}>
										{p.name} ({p.pos})
									</option>
								))}
							</select>
							<div className="form-text">
								The stopper is assigned to the opponent's most dangerous scorer
								whenever both are on the court.
							</div>
							<hr />
							<div className="form-check mb-2">
								<input
									className="form-check-input"
									type="checkbox"
									id="clutch-coverage-toggle"
									checked={clutchCoverage !== undefined}
									onChange={(event) => {
										const checked = event.currentTarget.checked;
										update((draft) => {
											if (checked) {
												draft.defense!.clutchCoverage = {
													...(draft.defense!.coverage ?? {
														drop: 50,
														switch: 50,
														ice: 50,
													}),
												};
											} else {
												delete draft.defense!.clutchCoverage;
											}
										});
									}}
								/>
								<label
									className="form-check-label"
									htmlFor="clutch-coverage-toggle"
								>
									Override coverage in the last 2 minutes
								</label>
							</div>
							{clutchCoverage ? (
								<>
									<Slider
										label="Clutch drop"
										value={clutchCoverage.drop ?? 50}
										display={(v) => `${v}%`}
										onChange={(value) =>
											update((draft) => {
												draft.defense!.clutchCoverage!.drop = value;
											})
										}
									/>
									<Slider
										label="Clutch switch"
										value={clutchCoverage.switch ?? 50}
										display={(v) => `${v}%`}
										onChange={(value) =>
											update((draft) => {
												draft.defense!.clutchCoverage!.switch = value;
											})
										}
									/>
									<Slider
										label="Clutch ice"
										value={clutchCoverage.ice ?? 50}
										display={(v) => `${v}%`}
										onChange={(value) =>
											update((draft) => {
												draft.defense!.clutchCoverage!.ice = value;
											})
										}
									/>
								</>
							) : null}
						</div>
					</div>

					<div className="card mb-3">
						<div className="card-header">Tactical board (J8 drawings)</div>
						<div className="card-body">
							<p className="text-body-secondary small mb-2">
								Import a board exported as JSON from the 2D tactical board
								(Export JSON). Drawings belong to your team: zones, pass arrows,
								cuts and screens are then applied by the engine in every 2D
								match.
							</p>
							<p className="mb-2">
								<strong>{drawings.length}</strong> drawing(s) loaded
								{drawings.length > 0 ? (
									<>
										{" "}
										<button
											type="button"
											className="btn btn-outline-secondary btn-sm ms-2"
											onClick={() => {
												update((draft) => {
													draft.drawings = [];
												});
												setBoardMessage({
													type: "ok",
													text: "Drawings cleared.",
												});
											}}
										>
											Clear drawings
										</button>
									</>
								) : null}
							</p>
							<input
								type="file"
								accept="application/json,.json"
								className="form-control form-control-sm mb-2"
								onChange={async (event) => {
									const file = event.currentTarget.files?.[0];
									if (file) {
										importBoardJson(await file.text());
									}
								}}
							/>
							<textarea
								className="form-control form-control-sm mb-2"
								rows={3}
								placeholder="Or paste board JSON here…"
								value={boardText}
								onChange={(event) => setBoardText(event.currentTarget.value)}
							/>
							<button
								type="button"
								className="btn btn-primary btn-sm"
								disabled={boardText.trim().length === 0}
								onClick={() => importBoardJson(boardText)}
							>
								Import drawings
							</button>
							{boardMessage ? (
								<div
									className={`small mt-2 ${
										boardMessage.type === "error"
											? "text-danger"
											: "text-success"
									}`}
								>
									{boardMessage.text}
								</div>
							) : null}
						</div>
					</div>

					<div className="card mb-3">
						<div className="card-header">How it works</div>
						<div className="card-body">
							<ul className="mb-2">
								<li>
									<strong>Offense:</strong> tempo sets possession length, shot
									profile biases the shot zones, pick-and-roll controls ball
									screens, roles guide who handles, screens, cuts and posts up.
								</li>
								<li>
									<strong>Playbook:</strong> calling a set such as{" "}
									{Array.from(presetNames)
										.map(
											(n) =>
												ACTION_LABELS[
													(props.presets.find((p) => p.name === n)?.action ??
														"motion") as keyof typeof ACTION_LABELS
												] ?? n,
										)
										.join(", ")}{" "}
									biases its target zone and action.
								</li>
								<li>
									<strong>Defense:</strong> coverage weights choose drop, switch
									or ice on screens; help depth and pressure tune off-ball sag
									and on-ball denial; the stopper takes the opponent's top
									threat.
								</li>
							</ul>
							<a href={helpers.leagueUrl(["roster"])}>Back to roster</a>
						</div>
					</div>
				</div>
			</div>
		</>
	);
};

export default Tactics;
