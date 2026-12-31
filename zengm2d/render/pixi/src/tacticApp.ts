/**
 * Vue tactique interactive : assemble le parquet dynamique, les pions
 * draggables (souris + tactile), les outils de dessin, l'animation, les
 * schemas persistes, l'annulation et les exports.
 *
 * La logique d'UI (DOM) est dans tactic-ui.ts ; ce module reste le noyau
 * canvas, testable sans DOM.
 */
import { Container, Graphics, Text, TextStyle } from "pixi.js";
import { createEngine2D } from "./engine2d.ts";
import { buildParquet, deriveParquet, type ParquetPalette } from "./parquet.ts";
import { renderElement, eraseAt, hitElement, elementAnchor, translateElement, type ToolMode } from "./tacticDraw.ts";
import {
	type TacticBoard,
	type DrawElement,
	type Mutation,
	createBoard,
	clampToCourt,
	START_POSITIONS,
	COURT_LENGTH,
	COURT_WIDTH,
} from "./tacticModel.ts";

export type Pointer = { x: number; y: number };

export class TacticEngine {
	board: TacticBoard;
	undoStack: Mutation[] = [];
	redoStack: Mutation[] = [];
	tool: ToolMode = "select";
	selectedDrawId: string | null = null;
	palette: ParquetPalette;
	dragTarget: { kind: "pion" | "ballon" | "dessin"; id: string; offset: { x: number; y: number } } | null = null;
	draft: DrawElement | null = null;
	eraserPath: Array<{ x: number; y: number }> = [];
	listeners: Array<() => void> = [];

	view: Awaited<ReturnType<typeof createEngine2D>>;

	constructor(view: Awaited<ReturnType<typeof createEngine2D>>, board: TacticBoard) {
		this.view = view;
		this.board = board;
		this.palette = deriveParquet(board.teams[board.parquetTeam].primary, board.teams[board.parquetTeam === 0 ? 1 : 0].primary);
	}

	// ------------------------------------------------------------------
	// Coordonnees ecran <-> metres
	// ------------------------------------------------------------------

	toMeters(screenX: number, screenY: number): Pointer {
		return { x: (screenX - this.view.offsetX) / this.view.scale, y: (screenY - this.view.offsetY) / this.view.scale };
	}

	toScreen(metersX: number, metersY: number): Pointer {
		return { x: this.view.offsetX + metersX * this.view.scale, y: this.view.offsetY + metersY * this.view.scale };
	}

	// ------------------------------------------------------------------
	// Parquet
	// ------------------------------------------------------------------

	applyParquetColors(homeHex: string, awayHex: string, parquetTeam: 0 | 1): void {
		this.board.teams[0].primary = homeHex;
		this.board.teams[1].primary = awayHex;
		this.board.parquetTeam = parquetTeam;
		this.palette = deriveParquet(
			this.board.teams[parquetTeam].primary,
			this.board.teams[parquetTeam === 0 ? 1 : 0].primary,
		);
		buildParquet(this.view.floorLayer, this.view.scale, this.palette);
	}

	// ------------------------------------------------------------------
	// Annuler / retablir
	// ------------------------------------------------------------------

	private snapshotDrawings(): DrawElement[] {
		return JSON.parse(JSON.stringify(this.board.drawings)) as DrawElement[];
	}

	applyMutation(mutation: Mutation): void {
		switch (mutation.type) {
			case "positions":
				this.board.positions = mutation.after;
				break;
			case "ball":
				this.board.ball = mutation.after;
				break;
			case "drawings":
				this.board.drawings = mutation.after;
				break;
			case "board":
				Object.assign(this.board, mutation.after);
				break;
		}
		this.undoStack.push(mutation);
		this.redoStack = [];
	}

	undo(): boolean {
		const mutation = this.undoStack.pop();
		if (!mutation) {
			return false;
		}
		switch (mutation.type) {
			case "positions":
				this.board.positions = mutation.before;
				break;
			case "ball":
				this.board.ball = mutation.before;
				break;
			case "drawings":
				this.board.drawings = mutation.before;
				break;
			case "board":
				Object.assign(this.board, mutation.before);
				break;
		}
		this.redoStack.push(mutation);
		this.emit();
		return true;
	}

	redo(): boolean {
		const mutation = this.redoStack.pop();
		if (!mutation) {
			return false;
		}
		this.applyMutationSilent(mutation);
		this.undoStack.push(mutation);
		this.emit();
		return true;
	}

	private applyMutationSilent(mutation: Mutation): void {
		switch (mutation.type) {
			case "positions":
				this.board.positions = mutation.after;
				break;
			case "ball":
				this.board.ball = mutation.after;
				break;
			case "drawings":
				this.board.drawings = mutation.after;
				break;
			case "board":
				Object.assign(this.board, mutation.after);
				break;
		}
	}

	// ------------------------------------------------------------------
	// Interactions pions / ballon
	// ------------------------------------------------------------------

	beginDrag(screenX: number, screenY: number): boolean {
		const point = this.toMeters(screenX, screenY);
		// Ballon d'abord (plus petit).
		if (Math.hypot(this.board.ball.x - point.x, this.board.ball.y - point.y) < 0.9) {
			this.dragTarget = { kind: "ballon", id: "ball", offset: { x: this.board.ball.x - point.x, y: this.board.ball.y - point.y } };
			return true;
		}
		for (const [pid, position] of Object.entries(this.board.positions)) {
			if (Math.hypot(position.x - point.x, position.y - point.y) < 1.0) {
				this.dragTarget = { kind: "pion", id: pid, offset: { x: position.x - point.x, y: position.y - point.y } };
				return true;
			}
		}
		return false;
	}

	moveDrag(screenX: number, screenY: number): boolean {
		if (!this.dragTarget) {
			return false;
		}
		const point = this.toMeters(screenX, screenY);
		const x = point.x + this.dragTarget.offset.x;
		const y = point.y + this.dragTarget.offset.y;
		if (this.dragTarget.kind === "ballon") {
			const clamped = clampToCourt(x, y, this.board.halfCourt);
			this.board.ball = { ...this.board.ball, x: clamped.x, y: clamped.y, z: 0 };
		} else {
			const clamped = clampToCourt(x, y, this.board.halfCourt);
			this.board.positions[this.dragTarget.id] = clamped;
		}
		return true;
	}

	endDrag(): Mutation | null {
		if (!this.dragTarget) {
			return null;
		}
		const target = this.dragTarget;
		this.dragTarget = null;
		return { type: target.kind === "ballon" ? "ball" : "positions", before: {} as never, after: {} as never } as Mutation;
	}

	// ------------------------------------------------------------------
	// Dessin
	// ------------------------------------------------------------------

	toolDown(point: Pointer, team: 0 | 1 | null, text?: string): void {
		const clamped = clampToCourt(point.x, point.y, this.board.halfCourt);
		if (this.tool === "select") {
			const found = [...this.board.drawings].reverse().find((element) => hitElement(element, clamped.x, clamped.y, this.view.scale));
			this.selectedDrawId = found?.id ?? null;
			if (found) {
				const anchor = elementAnchor(found);
				this.dragTarget = { kind: "dessin", id: found.id, offset: { x: anchor.x - clamped.x, y: anchor.y - clamped.y } };
			}
			this.emit();
			return;
		}
		if (this.tool === "gomme") {
			this.eraserPath = [clamped];
			return;
		}
		if (this.tool.startsWith("fleche") || this.tool === "libre") {
			const arrow = this.tool.startsWith("fleche") ? (this.tool.replace("fleche-", "") as "passe" | "dribble" | "ecran" | "deplacement") : undefined;
			this.draft = this.tool === "libre"
				? { id: `d_${Date.now().toString(36)}`, kind: "libre", points: [clamped], team }
				: { id: `d_${Date.now().toString(36)}`, kind: "fleche", arrow: arrow ?? "deplacement", points: [clamped, clamped], team };
			return;
		}
		if (this.tool === "zone") {
			this.draft = { id: `d_${Date.now().toString(36)}`, kind: "zone", x: clamped.x, y: clamped.y, w: 0, h: 0, team };
			return;
		}
		if (this.tool === "texte" && text) {
			const element: DrawElement = { id: `d_${Date.now().toString(36)}`, kind: "texte", x: clamped.x, y: clamped.y, text, team };
			const before = this.snapshotDrawings();
			this.board.drawings.push(element);
			this.undoStack.push({ type: "drawings", before, after: this.snapshotDrawings() });
			this.redoStack = [];
			this.emit();
		}
	}

	toolMove(point: Pointer): void {
		const clamped = clampToCourt(point.x, point.y, this.board.halfCourt);
		if (this.tool === "gomme" && this.eraserPath.length > 0) {
			this.eraserPath.push(clamped);
			return;
		}
		if (this.dragTarget?.kind === "dessin") {
			const element = this.board.drawings.find((candidate) => candidate.id === this.dragTarget?.id);
			if (element) {
				const anchor = elementAnchor(element);
				translateElement(element, clamped.x + this.dragTarget.offset.x - anchor.x, clamped.y + this.dragTarget.offset.y - anchor.y);
			}
			return;
		}
		if (!this.draft) {
			return;
		}
		if (this.draft.kind === "fleche" || this.draft.kind === "libre") {
			this.draft.points.push(clamped);
		} else if (this.draft.kind === "zone") {
			this.draft.w = clamped.x - this.draft.x;
			this.draft.h = clamped.y - this.draft.y;
		}
	}

	toolUp(): Mutation | null {
		if (this.tool === "gomme" && this.eraserPath.length > 0) {
			const before = this.snapshotDrawings();
			this.board.drawings = eraseAt(this.board.drawings, this.eraserPath, this.view.scale);
			this.eraserPath = [];
			if (JSON.stringify(before) !== JSON.stringify(this.board.drawings)) {
				const mutation: Mutation = { type: "drawings", before, after: this.snapshotDrawings() };
				this.undoStack.push(mutation);
				this.redoStack = [];
				this.emit();
				return mutation;
			}
			return null;
		}
		if (this.dragTarget?.kind === "dessin") {
			this.dragTarget = null;
			this.emit();
			return null; // le deplacement de dessin est capture par l'UI au debut du drag
		}
		if (!this.draft) {
			return null;
		}
		const draft = this.draft;
		this.draft = null;
		const valid =
			(draft.kind === "zone" && Math.abs(draft.w) > 0.4 && Math.abs(draft.h) > 0.4) ||
			((draft.kind === "fleche" || draft.kind === "libre") && draft.points.length >= 2 &&
				Math.hypot(draft.points[draft.points.length - 1].x - draft.points[0].x, draft.points[draft.points.length - 1].y - draft.points[0].y) > 0.4);
		if (!valid) {
			return null;
		}
		if (draft.kind === "zone") {
			draft.x = Math.min(draft.x, draft.x + draft.w);
			draft.y = Math.min(draft.y, draft.y + draft.h);
			draft.w = Math.abs(draft.w);
			draft.h = Math.abs(draft.h);
		}
		if (draft.kind === "fleche" || draft.kind === "libre") {
			draft.points = [draft.points[0], ...draft.points.filter((_, index) => index > 0 && index % 3 === 0), draft.points[draft.points.length - 1]];
			const unique = [draft.points[0]];
			for (const point of draft.points.slice(1)) {
				if (Math.hypot(point.x - unique[unique.length - 1].x, point.y - unique[unique.length - 1].y) > 0.15) {
					unique.push(point);
				}
			}
			draft.points = unique;
		}
		const before = this.snapshotDrawings();
		this.board.drawings.push(draft);
		const mutation: Mutation = { type: "drawings", before, after: this.snapshotDrawings() };
		this.undoStack.push(mutation);
		this.redoStack = [];
		this.emit();
		return mutation;
	}

	deleteSelected(): boolean {
		if (!this.selectedDrawId) {
			return false;
		}
		const before = this.snapshotDrawings();
		this.board.drawings = this.board.drawings.filter((element) => element.id !== this.selectedDrawId);
		this.selectedDrawId = null;
		this.undoStack.push({ type: "drawings", before, after: this.snapshotDrawings() });
		this.redoStack = [];
		this.emit();
		return true;
	}

	resetPositions(): Mutation {
		const before = JSON.parse(JSON.stringify(this.board.positions));
		const after = START_POSITIONS();
		const mutation: Mutation = { type: "positions", before, after };
		this.board.positions = after;
		this.board.ball = { x: COURT_LENGTH / 2, y: COURT_WIDTH / 2, z: 0 };
		this.undoStack.push(mutation);
		this.redoStack = [];
		this.emit();
		return mutation;
	}

	// ------------------------------------------------------------------
	// Rendu du calque dessin + pions
	// ------------------------------------------------------------------

	redraw(layer: Container, teams: [{ primary: string }, { primary: string }]): void {
		layer.removeChildren();
		for (const element of this.board.drawings) {
			renderElement(element, layer, teams, this.view.scale, element.id === this.selectedDrawId);
		}
		if (this.draft) {
			renderElement(this.draft, layer, teams, this.view.scale, false);
		}
		if (this.eraserPath.length > 1) {
			const g = new Graphics();
			g.moveTo(this.eraserPath[0].x * this.view.scale, this.eraserPath[0].y * this.view.scale);
			for (const point of this.eraserPath.slice(1)) {
				g.lineTo(point.x * this.view.scale, point.y * this.view.scale);
			}
			g.stroke({ color: 0xff6b6b, width: 6, alpha: 0.4 });
			layer.addChild(g);
		}
	}

	emit(): void {
		for (const listener of this.listeners) {
			listener();
		}
	}

	onChange(listener: () => void): void {
		this.listeners.push(listener);
	}

	// ------------------------------------------------------------------
	// Animation
	// ------------------------------------------------------------------

	captureStep(label: string): void {
		this.board.animation.steps.push({
			positions: JSON.parse(JSON.stringify(this.board.positions)),
			ball: { ...this.board.ball },
			label,
		});
	}

	renderAnimationFrame(t: number): void {
		// t dans [0, steps-1] ; interpole lineairement entre deux etapes.
		const steps = this.board.animation.steps;
		if (steps.length < 2) {
			return;
		}
		const clamped = Math.max(0, Math.min(steps.length - 1, t));
		const i = Math.floor(clamped);
		const frac = clamped - i;
		const a = steps[i];
		const b = steps[Math.min(steps.length - 1, i + 1)];
		for (const [pid, position] of Object.entries(b.positions)) {
			const start = a.positions[pid] ?? position;
			this.board.positions[pid] = {
				x: start.x + (position.x - start.x) * frac,
				y: start.y + (position.y - start.y) * frac,
			};
		}
		this.board.ball = {
			x: a.ball.x + (b.ball.x - a.ball.x) * frac,
			y: a.ball.y + (b.ball.y - a.ball.y) * frac,
			z: a.ball.z + (b.ball.z - a.ball.z) * frac,
		};
	}
}
