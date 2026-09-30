/** Contexte Canvas 2D enregistreur : permet de tester le rendu sans navigateur. */
import type { CanvasContextLike } from "../src/context.ts";

export type RecordedCall = {
	method: string;
	args: unknown[];
	fillStyle?: string;
	strokeStyle?: string;
};

export class RecordingContext implements CanvasContextLike {
	calls: RecordedCall[];
	fillStyle: string;
	strokeStyle: string;
	lineWidth: number;
	lineCap: string;
	font: string;
	textAlign: string;
	textBaseline: string;
	globalAlpha: number;

	constructor() {
		this.calls = [];
		this.fillStyle = "#000";
		this.strokeStyle = "#000";
		this.lineWidth = 1;
		this.lineCap = "butt";
		this.font = "";
		this.textAlign = "start";
		this.textBaseline = "alphabetic";
		this.globalAlpha = 1;
	}

	private record(method: string, args: unknown[]): void {
		this.calls.push({
			method,
			args,
			fillStyle: this.fillStyle,
			strokeStyle: this.strokeStyle,
		});
	}

	save(): void {
		this.record("save", []);
	}
	restore(): void {
		this.record("restore", []);
	}
	translate(x: number, y: number): void {
		this.record("translate", [x, y]);
	}
	scale(x: number, y: number): void {
		this.record("scale", [x, y]);
	}
	beginPath(): void {
		this.record("beginPath", []);
	}
	closePath(): void {
		this.record("closePath", []);
	}
	moveTo(x: number, y: number): void {
		this.record("moveTo", [x, y]);
	}
	lineTo(x: number, y: number): void {
		this.record("lineTo", [x, y]);
	}
	arc(x: number, y: number, r: number, s: number, e: number): void {
		this.record("arc", [x, y, r, s, e]);
	}
	ellipse(
		x: number,
		y: number,
		rx: number,
		ry: number,
		rot: number,
		s: number,
		e: number,
	): void {
		this.record("ellipse", [x, y, rx, ry, rot, s, e]);
	}
	rect(x: number, y: number, w: number, h: number): void {
		this.record("rect", [x, y, w, h]);
	}
	fill(): void {
		this.record("fill", []);
	}
	stroke(): void {
		this.record("stroke", []);
	}
	fillRect(x: number, y: number, w: number, h: number): void {
		this.record("fillRect", [x, y, w, h]);
	}
	strokeRect(x: number, y: number, w: number, h: number): void {
		this.record("strokeRect", [x, y, w, h]);
	}
	clearRect(x: number, y: number, w: number, h: number): void {
		this.record("clearRect", [x, y, w, h]);
	}
	setLineDash(segments: number[]): void {
		this.record("setLineDash", [segments]);
	}
	fillText(text: string, x: number, y: number): void {
		this.record("fillText", [text, x, y]);
	}
	measureText(text: string): { width: number } {
		return { width: text.length * 6 };
	}

	/** Tous les textes dessines (pour verifier le HUD). */
	texts(): string[] {
		return this.calls
			.filter((call) => call.method === "fillText")
			.map((call) => String(call.args[0]));
	}

	count(method: string): number {
		return this.calls.filter((call) => call.method === method).length;
	}

	reset(): void {
		this.calls = [];
	}
}
