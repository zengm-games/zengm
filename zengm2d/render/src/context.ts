/**
 * Abstraction minimale du contexte Canvas 2D.
 * Elle permet de tester tout le rendu hors navigateur (avec un contexte
 * enregistreur) et d'envisager un portage PixiJS/WebGL sans reecrire la logique.
 */
export type CanvasContextLike = {
	save(): void;
	restore(): void;
	translate(x: number, y: number): void;
	scale(x: number, y: number): void;
	beginPath(): void;
	closePath(): void;
	moveTo(x: number, y: number): void;
	lineTo(x: number, y: number): void;
	arc(
		x: number,
		y: number,
		radius: number,
		start: number,
		end: number,
		/** Sens de parcours (comme CanvasRenderingContext2D.arc). */
		counterclockwise?: boolean,
	): void;
	ellipse(
		x: number,
		y: number,
		rx: number,
		ry: number,
		rotation: number,
		start: number,
		end: number,
	): void;
	rect(x: number, y: number, w: number, h: number): void;
	fill(): void;
	stroke(): void;
	fillRect(x: number, y: number, w: number, h: number): void;
	strokeRect(x: number, y: number, w: number, h: number): void;
	clearRect(x: number, y: number, w: number, h: number): void;
	setLineDash(segments: number[]): void;
	fillText(text: string, x: number, y: number): void;
	measureText(text: string): { width: number };
	fillStyle: string;
	strokeStyle: string;
	lineWidth: number;
	lineCap: string;
	font: string;
	textAlign: string;
	textBaseline: string;
	globalAlpha: number;
};
