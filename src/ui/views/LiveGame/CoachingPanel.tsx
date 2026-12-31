/**
 * Panneau de coaching en direct (V2) : affiche pendant un temps-mort ou une
 * pause de fin de quart-temps. Le coach ajuste les curseurs tactiques de son
 * equipe puis relance la simulation ; le worker re-simule le segment courant
 * depuis son snapshot avec les nouvelles commandes.
 */
import { useState } from "react";
import type { LiveSessionInfo } from "../../../common/liveCoaching.ts";
import {
	normalizeTeamTactics,
	PLAY_PRESETS,
	type TeamTactics,
} from "../../../common/tactics.ts";

type CoachingPanelProps = {
	mode: "timeout" | "quarter";
	info: LiveSessionInfo;
	tactics: TeamTactics;
	periodTitle: string;
	busy: boolean;
	error?: string | null;
	onResume: (tactics: TeamTactics) => void;
};

type SliderProps = {
	label: string;
	value: number;
	min: number;
	max: number;
	step: number;
	format?: (value: number) => string;
	onChange: (value: number) => void;
};

const Slider = ({
	label,
	value,
	min,
	max,
	step,
	format,
	onChange,
}: SliderProps) => (
	<label className="live-coaching-slider">
		<span className="live-coaching-slider-head">
			<span>{label}</span>
			<b>{format ? format(value) : Math.round(value)}</b>
		</span>
		<input
			type="range"
			min={min}
			max={max}
			step={step}
			value={value}
			onChange={(event) => onChange(Number(event.target.value))}
		/>
	</label>
);

const CoachingPanel = ({
	mode,
	info,
	tactics,
	periodTitle,
	busy,
	error,
	onResume,
}: CoachingPanelProps) => {
	const initial = normalizeTeamTactics(tactics);
	const [draft, setDraft] = useState<TeamTactics>(() =>
		normalizeTeamTactics(tactics),
	);

	const patchOffense = (
		changes: Partial<NonNullable<TeamTactics["offense"]>>,
	) => {
		setDraft((prev) => ({
			...prev,
			offense: { ...(prev.offense ?? {}), ...changes },
		}));
	};
	const patchDefense = (
		changes: Partial<NonNullable<TeamTactics["defense"]>>,
	) => {
		setDraft((prev) => ({
			...prev,
			defense: { ...(prev.defense ?? {}), ...changes },
		}));
	};
	const patchShotProfile = (
		zone: "threePointer" | "atRim" | "lowPost" | "midRange",
		value: number,
	) => {
		setDraft((prev) => ({
			...prev,
			offense: {
				...(prev.offense ?? {}),
				shotProfile: {
					...(prev.offense?.shotProfile ?? {}),
					[zone]: value,
				},
			},
		}));
	};
	const patchCoverage = (kind: "drop" | "switch" | "ice", value: number) => {
		setDraft((prev) => ({
			...prev,
			defense: {
				...(prev.defense ?? {}),
				coverage: {
					...(prev.defense?.coverage ?? {}),
					[kind]: value,
				},
			},
		}));
	};

	const playbookNames = (draft.offense?.playbook ?? [])
		.map((set) => set.name)
		.filter(Boolean);
	const setOptions = Array.from(
		new Set([
			...PLAY_PRESETS.map((preset) => preset.name),
			...playbookNames,
			...(initial.offense?.playbook ?? []).map((set) => set.name),
		]),
	);
	const remainingTimeouts = info.timeoutsLeft[info.userSide] ?? 0;
	const title = mode === "timeout" ? "Temps-mort" : periodTitle;
	const submitLabel =
		mode === "timeout" ? "Reprendre le jeu" : "Coup d'envoi suivant";

	return (
		<div className="live-coaching-backdrop" role="presentation">
			<div
				className="live-coaching-panel"
				role="dialog"
				aria-modal="true"
				aria-label={title}
			>
				<header className="live-coaching-head">
					<div>
						<div className="live-coaching-eyebrow">
							{mode === "timeout"
								? "Coaching · temps-mort"
								: "Coaching · pause"}
						</div>
						<h2>{title}</h2>
					</div>
					<div className="live-coaching-meta">
						<span>Temps-morts restants</span>
						<b>{remainingTimeouts}</b>
					</div>
				</header>

				<div className="live-coaching-body">
					<section>
						<h3>Attaque</h3>
						<label className="live-coaching-select">
							<span>Système actif</span>
							<select
								value={draft.offense?.activeSet ?? ""}
								onChange={(event) =>
									patchOffense({
										activeSet:
											event.target.value === "" ? null : event.target.value,
									})
								}
							>
								<option value="">Adaptatif (aucun système)</option>
								{setOptions.map((name) => (
									<option key={name} value={name}>
										{name}
									</option>
								))}
							</select>
						</label>
						<div className="live-coaching-grid">
							<Slider
								label="Tempo"
								value={draft.offense?.tempo ?? 50}
								min={0}
								max={100}
								step={1}
								onChange={(value) => patchOffense({ tempo: value })}
							/>
							<Slider
								label="Pick and roll"
								value={draft.offense?.pickAndRollRate ?? 50}
								min={0}
								max={100}
								step={1}
								onChange={(value) => patchOffense({ pickAndRollRate: value })}
							/>
							<Slider
								label="Circulation"
								value={draft.offense?.ballMovement ?? 50}
								min={0}
								max={100}
								step={1}
								onChange={(value) => patchOffense({ ballMovement: value })}
							/>
							<Slider
								label="Transition"
								value={draft.offense?.transition ?? 50}
								min={0}
								max={100}
								step={1}
								onChange={(value) => patchOffense({ transition: value })}
							/>
						</div>
						<h4>Profil de tir (poids)</h4>
						<div className="live-coaching-grid">
							<Slider
								label="3 points"
								value={draft.offense?.shotProfile?.threePointer ?? 1}
								min={0.5}
								max={2}
								step={0.05}
								format={(value) => `×${value.toFixed(2)}`}
								onChange={(value) => patchShotProfile("threePointer", value)}
							/>
							<Slider
								label="Près du cercle"
								value={draft.offense?.shotProfile?.atRim ?? 1}
								min={0.5}
								max={2}
								step={0.05}
								format={(value) => `×${value.toFixed(2)}`}
								onChange={(value) => patchShotProfile("atRim", value)}
							/>
							<Slider
								label="Poste bas"
								value={draft.offense?.shotProfile?.lowPost ?? 1}
								min={0.5}
								max={2}
								step={0.05}
								format={(value) => `×${value.toFixed(2)}`}
								onChange={(value) => patchShotProfile("lowPost", value)}
							/>
							<Slider
								label="Mi-distance"
								value={draft.offense?.shotProfile?.midRange ?? 1}
								min={0.5}
								max={2}
								step={0.05}
								format={(value) => `×${value.toFixed(2)}`}
								onChange={(value) => patchShotProfile("midRange", value)}
							/>
						</div>
					</section>

					<section>
						<h3>Défense</h3>
						<h4>Couverture sur écran</h4>
						<div className="live-coaching-grid">
							<Slider
								label="Drop"
								value={draft.defense?.coverage?.drop ?? 50}
								min={0}
								max={100}
								step={1}
								onChange={(value) => patchCoverage("drop", value)}
							/>
							<Slider
								label="Switch"
								value={draft.defense?.coverage?.switch ?? 50}
								min={0}
								max={100}
								step={1}
								onChange={(value) => patchCoverage("switch", value)}
							/>
							<Slider
								label="Ice"
								value={draft.defense?.coverage?.ice ?? 50}
								min={0}
								max={100}
								step={1}
								onChange={(value) => patchCoverage("ice", value)}
							/>
						</div>
						<div className="live-coaching-grid">
							<Slider
								label="Pression sur le porteur"
								value={draft.defense?.pressure ?? 50}
								min={0}
								max={100}
								step={1}
								onChange={(value) => patchDefense({ pressure: value })}
							/>
							<Slider
								label="Profondeur de l'aide"
								value={draft.defense?.helpDepth ?? 50}
								min={0}
								max={100}
								step={1}
								onChange={(value) => patchDefense({ helpDepth: value })}
							/>
						</div>
					</section>
				</div>

				{error ? <p className="live-coaching-error">{error}</p> : null}

				<footer className="live-coaching-foot">
					<button
						type="button"
						className="live-module-action"
						disabled={busy}
						onClick={() => setDraft(normalizeTeamTactics(tactics))}
					>
						Réinitialiser
					</button>
					<button
						type="button"
						className="live-module-action live-module-action-primary live-coaching-submit"
						disabled={busy}
						onClick={() => onResume(draft)}
					>
						{busy ? "Simulation…" : submitLabel}
					</button>
				</footer>
			</div>
		</div>
	);
};

export default CoachingPanel;
