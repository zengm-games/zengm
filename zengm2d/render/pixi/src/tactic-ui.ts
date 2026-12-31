/**
 * UI de la vue tactique : DOM au-dessus du canvas Pixi.
 * Toute la logique de wiring : outils, equipes/couleurs, schemas, animation,
 * undo/redo, exports PNG/PDF, messages d'erreur en francais.
 */
import { Graphics, Text, TextStyle, Container } from "pixi.js";
import { createEngine2D, courtTransform } from "./engine2d.ts";
import { TacticEngine } from "./tacticApp.ts";
import { TacticStore } from "./tacticStore.ts";
import {
	createBoard,
	validateBoard,
	type TacticBoard,
	type DrawElement,
} from "./tacticModel.ts";
import { renderElement } from "./tacticDraw.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
	const element = document.getElementById(id);
	if (!element) {
		throw new Error(`Element DOM manquant : #${id}`);
	}
	return element as T;
};

export type TacticUIRefs = {
	app: Awaited<ReturnType<typeof createEngine2D>>;
	engine: TacticEngine;
	store: TacticStore;
	currentId: string | null;
};

let engineRef: TacticEngine | null = null;
let storeRef: TacticStore | null = null;
let appRef: Awaited<ReturnType<typeof createEngine2D>> | null = null;
let drawLayerRef: Container | null = null;
let currentId: string | null = null;
let tool: string = "select";
let drawTeam: 0 | 1 | null = null;
let animPlaying = false;
let animCursor = 0;
let lastFrameTime = 0;
let dragMutation: { type: "positions" | "ball"; before: unknown } | null = null;

const setStatus = (message: string, warn = false) => {
	const element = $("tactic-status");
	element.textContent = message;
	element.className = warn ? "status warn" : "status";
};

const refreshBoard = () => {
	const engine = engineRef!;
	const teams = engine.board.teams as [
		{ primary: string },
		{ primary: string },
	];
	// Parquet
	engine.palette = engine.palette;
	// Pions
	const scale = engine.view.scale;
	for (const [pid, position] of Object.entries(engine.board.positions)) {
		const sprite = pionSprites.get(pid);
		if (sprite) {
			const teamIndex = pid.startsWith("h") ? 0 : 1;
			sprite.body.position.set(
				engine.view.offsetX + position.x * scale,
				engine.view.offsetY + position.y * scale,
			);
			sprite.shadow.position.set(
				sprite.body.position.x,
				sprite.body.position.y + scale * 0.14,
			);
			const primary = teams[teamIndex].primary;
			const color = parseInt(primary.replace("#", ""), 16);
			sprite.body
				.clear()
				.circle(0, 0, Math.max(9, scale * 0.55))
				.fill(color)
				.stroke({ color: 0xffffff, width: 2, alpha: 0.85 });
			(sprite.body.children[0] as Text).text = pid.replace(/[ha]/, "");
		}
	}
	// Ballon
	const ballScale = scale;
	pionSprites
		.get("ball")!
		.body.position.set(
			engine.view.offsetX + engine.board.ball.x * ballScale,
			engine.view.offsetY +
				engine.board.ball.y * ballScale -
				engine.board.ball.z * ballScale * 0.85,
		);
	pionSprites
		.get("ball")!
		.shadow.position.set(
			engine.view.offsetX + engine.board.ball.x * ballScale,
			engine.view.offsetY + engine.board.ball.y * ballScale,
		);
	// Dessins
	engine.redraw(drawLayerRef!, teams);
};

const pionSprites = new Map<
	string,
	{ body: Graphics; shadow: Graphics; label: Text }
>();

const buildPions = () => {
	const engine = engineRef!;
	const scale = engine.view.scale;
	const radius = Math.max(9, scale * 0.55);
	for (const pid of Object.keys(engine.board.positions)) {
		const teamIndex = pid.startsWith("h") ? 0 : 1;
		const shadow = new Graphics()
			.circle(0, radius * 0.5, radius)
			.fill({ color: 0x000000, alpha: 0.35 });
		const body = new Graphics();
		const label = new Text({
			text: pid.replace(/[ha]/, ""),
			style: new TextStyle({
				fontFamily: "system-ui, sans-serif",
				fontSize: radius,
				fontWeight: "700",
				fill: 0xffffff,
			}),
		});
		label.anchor.set(0.5);
		body.addChild(label);
		body.eventMode = "static";
		body.cursor = "grab";
		engine.view.playersLayer.addChild(body);
		engine.view.shadowLayer.addChild(shadow);
		pionSprites.set(pid, { body, shadow, label });
	}
	const ballSprite = new Graphics()
		.circle(0, 0, Math.max(5, scale * 0.24))
		.fill(0xd4551e)
		.stroke({ color: 0x7a2c0a, width: 1.5 });
	const ballShadow = new Graphics()
		.circle(0, 0, Math.max(5, scale * 0.24))
		.fill({ color: 0x000000, alpha: 0.35 });
	engine.view.ballLayer.addChild(ballSprite);
	engine.view.shadowLayer.addChild(ballShadow);
	pionSprites.set("ball", {
		body: ballSprite,
		shadow: ballShadow,
		label: null as never,
	});
};

const pointerToCanvas = (event: PointerEvent): { x: number; y: number } => {
	const rect = ($("court") as HTMLCanvasElement).getBoundingClientRect();
	return { x: event.clientX - rect.left, y: event.clientY - rect.top };
};

const wirePointer = () => {
	const canvas = $("court") as HTMLCanvasElement;
	const engine = engineRef!;
	let drawing = false;

	canvas.addEventListener("pointerdown", (event) => {
		try {
			canvas.setPointerCapture(event.pointerId);
		} catch {
			// Pointer synthetique ou deja relache : sans capture, les moves
			// restent recus tant que le bouton est tenu sur l'element.
		}
		const point = pointerToCanvas(event);
		drawing = true;
		// 1. Pions/ballon
		if (engine.beginDrag(point.x, point.y)) {
			dragMutation =
				engine.dragTarget!.kind === "ballon"
					? { type: "ball", before: { ...engine.board.ball } }
					: {
							type: "positions",
							before: JSON.parse(JSON.stringify(engine.board.positions)),
						};
			return;
		}
		// 2. Outils de dessin (coordonnees en metres, converties d'ecran)
		const team = drawTeam;
		const meters = engine.toMeters(point.x, point.y);
		engine.toolDown(
			meters,
			team,
			tool === "texte"
				? ($("tool-text-input") as HTMLInputElement).value || "Texte"
				: undefined,
		);
		if (tool === "texte") {
			// le texte est pose en un clic : rien de plus a faire ici
		}
	});
	canvas.addEventListener("pointermove", (event) => {
		const point = pointerToCanvas(event);
		if (engine.dragTarget && engine.dragTarget.kind !== "dessin") {
			engine.moveDrag(point.x, point.y);
			refreshBoard();
			return;
		}
		if (!drawing) {
			return;
		}
		engine.toolMove(engine.toMeters(point.x, point.y));
		refreshBoard();
	});
	const finish = (event?: PointerEvent) => {
		if (!drawing) {
			return;
		}
		drawing = false;
		// Deplacement de pion/ballon -> mutation annulable
		if (
			dragMutation &&
			engine.dragTarget &&
			engine.dragTarget.kind !== "dessin"
		) {
			const after =
				engine.dragTarget.kind === "ballon"
					? { ...engine.board.ball }
					: JSON.parse(JSON.stringify(engine.board.positions));
			if (JSON.stringify(after) !== JSON.stringify(dragMutation.before)) {
				engine.undoStack.push({
					type: dragMutation.type,
					before: dragMutation.before,
					after,
				} as never);
				engine.redoStack = [];
			}
			dragMutation = null;
			engine.dragTarget = null;
			setStatus("Position mise à jour. (Ctrl+Z pour annuler)");
			return;
		}
		engine.endDrag();
		const mutation = engine.toolUp();
		if (mutation) {
			setStatus("Élément ajouté au schéma.");
		}
		refreshBoard();
	};
	canvas.addEventListener("pointerup", finish);
	canvas.addEventListener("pointercancel", finish);
	canvas.addEventListener("pointerleave", () => {});
};

const setTool = (next: string) => {
	tool = next;
	engineRef!.tool = next as never;
	for (const button of Array.from(document.querySelectorAll("[data-tool]"))) {
		button.classList.toggle(
			"active",
			(button as HTMLElement).dataset.tool === next,
		);
	}
};

const applyParquet = () => {
	const engine = engineRef!;
	const homeColor = ($("team0-primary") as HTMLInputElement).value;
	const awayColor = ($("team1-primary") as HTMLInputElement).value;
	const parquetTeam =
		($("select-parquet-team") as HTMLSelectElement).value === "1" ? 1 : 0;
	engine.applyParquetColors(homeColor, awayColor, parquetTeam);
	// Les couleurs des pions suivent les equipes
	for (const [pid, sprite] of pionSprites) {
		if (pid === "ball") {
			continue;
		}
		const teamIndex = pid.startsWith("h") ? 0 : 1;
		const color = parseInt(
			engine.board.teams[teamIndex].primary.replace("#", ""),
			16,
		);
		const radius = Math.max(9, engine.view.scale * 0.55);
		sprite.body
			.clear()
			.circle(0, 0, radius)
			.fill(color)
			.stroke({ color: 0xffffff, width: 2, alpha: 0.85 });
	}
	refreshBoard();
};

const refreshSchemaList = () => {
	const store = storeRef!;
	const list = $("schema-list");
	list.innerHTML = "";
	const entries = store.list();
	if (entries.length === 0) {
		const empty = document.createElement("li");
		empty.className = "empty";
		empty.textContent =
			"Aucun schéma enregistré. Créez-en un avec « Nouveau schéma ».";
		list.appendChild(empty);
		$("btn-save").setAttribute("disabled", "true");
		return;
	}
	$("btn-save").removeAttribute("disabled");
	for (const board of entries) {
		const item = document.createElement("li");
		item.dataset.id = board.id;
		const date = new Date(board.updatedAt);
		item.innerHTML =
			`<button class="schema-load" title="Charger ce schéma"><strong>${board.name.replace(/</g, "&lt;")}</strong>` +
			`<span class="meta">${date.toLocaleDateString("fr-FR")} ${date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} · ${board.drawings.length} élément(s)</span></button>` +
			`<span class="schema-actions">` +
			`<button class="icon-btn schema-duplicate" title="Dupliquer">⧉</button>` +
			`<button class="icon-btn schema-delete" title="Supprimer">🗑</button></span>`;
		list.appendChild(item);
	}
};

const loadBoard = (board: TacticBoard) => {
	const engine = engineRef!;
	engine.board = board;
	$<HTMLInputElement>("board-name").value = board.name;
	currentId = board.id;
	// couleurs UI
	$<HTMLInputElement>("team0-primary").value = board.teams[0].primary;
	$<HTMLInputElement>("team1-primary").value = board.teams[1].primary;
	$<HTMLSelectElement>("select-parquet-team").value = String(board.parquetTeam);
	applyParquet();
	refreshBoard();
	refreshAnimationPanel();
	setStatus(`Schéma « ${board.name} » chargé.`);
};

const wireSchemaPanel = () => {
	const store = storeRef!;
	$("btn-new").addEventListener("click", () => {
		const name =
			($("board-name") as HTMLInputElement).value.trim() || "Sans titre";
		const board = createBoard(name);
		const saved = store.save(board);
		if (!saved.ok) {
			setStatus(saved.error, true);
			return;
		}
		if (saved.warning) {
			setStatus(saved.warning, true);
		}
		currentId = board.id;
		loadBoard(board);
		refreshSchemaList();
		setStatus(`Nouveau schéma « ${board.name} » créé.`);
	});
	$("btn-save").addEventListener("click", () => {
		const engine = engineRef!;
		engine.board.name =
			($("board-name") as HTMLInputElement).value.trim() || "Sans titre";
		if (!currentId) {
			currentId = engine.board.id;
		}
		engine.board.id = currentId;
		const saved = store.save(engine.board);
		if (!saved.ok) {
			setStatus(saved.error, true);
			return;
		}
		refreshSchemaList();
		setStatus(
			saved.warning ??
				`Schéma « ${engine.board.name} » enregistré à ${new Date().toLocaleTimeString("fr-FR")}.`,
		);
	});
	$("schema-list").addEventListener("click", async (event) => {
		const target = event.target as HTMLElement;
		const item = target.closest("li[data-id]") as HTMLElement | null;
		if (!item) {
			return;
		}
		const id = item.dataset.id!;
		if (target.classList.contains("schema-delete")) {
			const result = store.delete(id);
			if (!result.ok) {
				setStatus(result.error, true);
				return;
			}
			if (currentId === id) {
				currentId = null;
			}
			refreshSchemaList();
			setStatus("Schéma supprimé.");
			return;
		}
		if (target.classList.contains("schema-duplicate")) {
			const loaded = store.load(id);
			if (!loaded.ok) {
				setStatus(loaded.error, true);
				return;
			}
			const copy: TacticBoard = JSON.parse(JSON.stringify(loaded.board));
			copy.id = `t_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`;
			copy.name = `${copy.name} (copie)`;
			copy.createdAt = new Date().toISOString();
			copy.updatedAt = copy.createdAt;
			const saved = store.save(copy);
			if (!saved.ok) {
				setStatus(saved.error, true);
				return;
			}
			refreshSchemaList();
			setStatus(`Schéma dupliqué : « ${copy.name} ».`);
			return;
		}
		const loaded = store.load(id);
		if (!loaded.ok) {
			setStatus(loaded.error, true);
			// Repli sur : recharger la liste pour purger l'entree corrompue.
			refreshSchemaList();
			return;
		}
		loadBoard(loaded.board);
	});
};

const refreshAnimationPanel = () => {
	const engine = engineRef!;
	const steps = $("animation-steps");
	steps.innerHTML = "";
	if (engine.board.animation.steps.length === 0) {
		const empty = document.createElement("li");
		empty.className = "empty";
		empty.textContent = "Aucune étape. Placez les pions puis « + Étape ».";
		steps.appendChild(empty);
		$("btn-anim-play").setAttribute("disabled", "true");
		return;
	}
	$("btn-anim-play").removeAttribute("disabled");
	engine.board.animation.steps.forEach((step, index) => {
		const item = document.createElement("li");
		item.innerHTML = `<span class="step-num">${index + 1}</span> ${step.label} <button class="icon-btn step-delete" data-index="${index}" title="Supprimer l'étape">✕</button>`;
		steps.appendChild(item);
	});
};

const wireAnimation = () => {
	const engine = engineRef!;
	$("btn-anim-step").addEventListener("click", () => {
		engine.captureStep(`Étape ${engine.board.animation.steps.length + 1}`);
		refreshAnimationPanel();
		setStatus(
			`Étape ${engine.board.animation.steps.length} capturée (positions + ballon).`,
		);
	});
	$("btn-anim-clear").addEventListener("click", () => {
		engine.board.animation.steps = [];
		animPlaying = false;
		refreshAnimationPanel();
		setStatus("Animation réinitialisée.");
	});
	$("btn-anim-play").addEventListener("click", () => {
		if (engine.board.animation.steps.length < 2) {
			setStatus("Il faut au moins 2 étapes pour lancer la lecture.", true);
			return;
		}
		animPlaying = !animPlaying;
		animCursor = 0;
		$("btn-anim-play").textContent = animPlaying ? "⏸ Pause" : "▶ Lecture";
	});
	$("anim-speed").addEventListener("input", (event) => {
		engine.board.animation.speed = Number(
			(event.target as HTMLInputElement).value,
		);
		setStatus(`Vitesse d'animation : x${engine.board.animation.speed}`);
	});
	$("animation-steps").addEventListener("click", (event) => {
		const target = event.target as HTMLElement;
		if (!target.classList.contains("step-delete")) {
			return;
		}
		const index = Number(target.dataset.index);
		engine.board.animation.steps.splice(index, 1);
		refreshAnimationPanel();
	});
};

const wireUndoRedo = () => {
	const engine = engineRef!;
	const undo = () => {
		if (engine.undo()) {
			refreshBoard();
			setStatus("Annulé.");
		} else {
			setStatus("Rien à annuler.", true);
		}
	};
	const redo = () => {
		if (engine.redo()) {
			refreshBoard();
			setStatus("Rétabli.");
		} else {
			setStatus("Rien à rétablir.", true);
		}
	};
	$("btn-undo").addEventListener("click", undo);
	$("btn-redo").addEventListener("click", redo);
	document.addEventListener("keydown", (event) => {
		if (
			(event.ctrlKey || event.metaKey) &&
			event.key.toLowerCase() === "z" &&
			!event.shiftKey
		) {
			event.preventDefault();
			undo();
		} else if (
			(event.ctrlKey || event.metaKey) &&
			(event.key.toLowerCase() === "y" ||
				(event.shiftKey && event.key.toLowerCase() === "z"))
		) {
			event.preventDefault();
			redo();
		} else if (event.key === "Delete" && engine.selectedDrawId) {
			engine.deleteSelected();
			refreshBoard();
			setStatus("Élément supprimé.");
		}
	});
	$("btn-delete-selected").addEventListener("click", () => {
		if (engine.deleteSelected()) {
			refreshBoard();
			setStatus("Élément supprimé.");
		} else {
			setStatus("Sélectionnez d'abord un élément (outil Sélection).", true);
		}
	});
};

const wireExports = () => {
	$("btn-export-png").addEventListener("click", () => {
		const canvas = $("court") as HTMLCanvasElement;
		try {
			const url = canvas.toDataURL("image/png");
			const link = document.createElement("a");
			link.download = `${($("board-name") as HTMLInputElement).value || "tactique"}.png`;
			link.href = url;
			link.click();
			setStatus("Image PNG exportée.");
		} catch (error) {
			setStatus(`Export PNG impossible : ${(error as Error).message}`, true);
		}
	});
	$("btn-export-json").addEventListener("click", () => {
		try {
			const board = engineRef!.board;
			const blob = new Blob([JSON.stringify(board, null, 2)], {
				type: "application/json",
			});
			const url = URL.createObjectURL(blob);
			const link = document.createElement("a");
			link.download = `${board.name || "tactique"}.json`;
			link.href = url;
			link.click();
			URL.revokeObjectURL(url);
			setStatus("Schéma exporté en JSON (à importer dans Tactics).");
		} catch (error) {
			setStatus(`Export JSON impossible : ${(error as Error).message}`, true);
		}
	});
	$("btn-export-pdf").addEventListener("click", () => {
		// PDF via la fenetre d'impression (sans dependance) : le navigateur
		// propose "Enregistrer au format PDF".
		try {
			const canvas = $("court") as HTMLCanvasElement;
			const image = canvas.toDataURL("image/png");
			const win = window.open("", "_blank", "width=980,height=720");
			if (!win) {
				setStatus(
					"La fenêtre d'impression a été bloquée par le navigateur. Autorisez les pop-ups pour exporter en PDF.",
					true,
				);
				return;
			}
			win.document.write(
				`<html><head><title>${($("board-name") as HTMLInputElement).value || "Tactique"}</title></head>` +
					`<body style="margin:0"><img src="${image}" style="width:100%"></body></html>`,
			);
			win.document.close();
			win.focus();
			win.print();
			setStatus(
				"Boîte d'impression ouverte : choisissez « Enregistrer au format PDF ».",
			);
		} catch (error) {
			setStatus(`Export PDF impossible : ${(error as Error).message}`, true);
		}
	});
};

const wireTools = () => {
	for (const button of Array.from(document.querySelectorAll("[data-tool]"))) {
		button.addEventListener("click", () => {
			setTool((button as HTMLElement).dataset.tool!);
			const labels: Record<string, string> = {
				select:
					"Sélection : cliquez un élément pour le déplacer ou le supprimer.",
				"fleche-passe":
					"Flèche passe : cliquez-glissez du passeur au réceptionneur.",
				"fleche-dribble": "Flèche dribble : tracez le chemin du porteur.",
				"fleche-ecran": "Flèche écran : tracez la ligne de l'écran.",
				"fleche-deplacement":
					"Flèche déplacement : tracez la course du joueur.",
				libre: "Tracé libre : dessinez à main levée.",
				zone: "Zone : cliquez-glissez pour encadrer une aire.",
				texte:
					"Texte : saisissez le texte ci-dessous puis cliquez sur le terrain.",
				gomme: "Gomme : frottez les éléments à supprimer.",
			};
			setStatus(labels[tool] ?? "");
		});
	}
	$("select-draw-team").addEventListener("change", (event) => {
		const value = (event.target as HTMLSelectElement).value;
		drawTeam = value === "none" ? null : value === "0" ? 0 : 1;
	});
	$("btn-reset-positions").addEventListener("click", () => {
		engineRef!.resetPositions();
		refreshBoard();
		setStatus("Positions réinitialisées (disposition de départ).");
	});
	$("btn-half-court").addEventListener("click", () => {
		const engine = engineRef!;
		engine.board.halfCourt = !engine.board.halfCourt;
		// Recentre et zoome sur un demi-terrain.
		const scale = engine.view.scale;
		const target = engine.board.halfCourt ? scale * 1.9 : scale;
		engine.view.world.scale.set(
			(target / scale) * engine.view.world.scale.x || target,
		);
		// Simple : re-echelle globale autour du centre du demi-terrain.
		engine.view.world.scale.set(
			engine.board.halfCourt
				? engine.view.world.scale.x * 1.9
				: engine.view.world.scale.x / 1.9,
		);
		setStatus(
			engine.board.halfCourt ? "Demi-terrain (zoom x1.9)." : "Terrain complet.",
		);
		refreshBoard();
	});
	$("team0-primary").addEventListener("input", applyParquet);
	$("team1-primary").addEventListener("input", applyParquet);
	$("select-parquet-team").addEventListener("change", applyParquet);
	$("team0-name").addEventListener("input", () => {});
};

const startLoop = () => {
	const engine = engineRef!;
	const tickerCallback = () => {
		if (animPlaying && engine.board.animation.steps.length >= 2) {
			const now = performance.now();
			const dt = Math.min(0.1, (now - lastFrameTime) / 1000);
			lastFrameTime = now;
			const total = engine.board.animation.steps.length - 1;
			animCursor += dt * engine.board.animation.speed;
			if (animCursor >= total) {
				animCursor = 0;
			}
			engine.renderAnimationFrame(animCursor);
			refreshBoard();
		}
	};
	engine.view.app.ticker.add(tickerCallback);
};

const startTacticUI = async (): Promise<void> => {
	const canvas = $("court") as HTMLCanvasElement;
	storeRef = new TacticStore();
	const app = await createEngine2D({
		canvas,
		width: canvas.clientWidth,
		height: canvas.clientHeight,
	});
	const board = createBoard("Nouveau schéma");
	const engine = new TacticEngine(app, board);
	engineRef = engine;
	appRef = app;
	drawLayerRef = new Container();
	// Les dessins sont en repere terrain brut (m metres x scale) : comme le
	// parquet, leur calque doit porter la marge de centrage.
	app.world.addChildAt(
		drawLayerRef,
		app.world.children.indexOf(app.floorLayer) + 1,
	);
	drawLayerRef.position.set(app.offsetX, app.offsetY);

	buildPions();
	applyParquet();
	wirePointer();
	wireTools();
	wireSchemaPanel();
	wireAnimation();
	wireUndoRedo();
	wireExports();
	refreshSchemaList();
	refreshAnimationPanel();
	setTool("select");
	// Equipe de dessin par defaut : domicile
	drawTeam = 0;
	startLoop();

	// Le canvas peut naitre sans mise en page (onglet masque) et un
	// redimensionnement ne recalcule rien tout seul : l'observateur reprend
	// l'echelle, le parquet et les pions a chaque taille reellement nouvelle.
	let lastWidth = 0;
	let lastHeight = 0;
	const applySize = (width: number, height: number) => {
		if (
			width < 2 ||
			height < 2 ||
			(width === lastWidth && height === lastHeight)
		) {
			return;
		}
		lastWidth = width;
		lastHeight = height;
		const { scale, offsetX, offsetY } = courtTransform(width, height);
		Object.assign(app, { scale, offsetX, offsetY });
		app.floorLayer.position.set(offsetX, offsetY);
		drawLayerRef?.position.set(offsetX, offsetY);
		app.app.renderer.resize(width, height);
		for (const layer of [app.playersLayer, app.shadowLayer, app.ballLayer]) {
			for (const child of layer.removeChildren()) {
				(child as { destroy?: () => void }).destroy?.();
			}
		}
		pionSprites.clear();
		buildPions();
		applyParquet();
	};
	new ResizeObserver((entries) => {
		const box = entries[0]?.contentRect;
		if (box) {
			applySize(box.width, box.height);
		}
	}).observe(canvas);
	(window as unknown as { __zengm2dEngine: TacticEngine }).__zengm2dEngine =
		engine;
	setStatus(
		storeRef.status === "localStorage"
			? "Vue tactique prête. Créez un schéma, dessinez, animez, sauvegardez."
			: "Vue tactique prête (stockage navigateur indisponible : sauvegarde mémoire pour cette session).",
	);
	// Charge le dernier schema au demarrage, s'il existe.
	const entries = storeRef.list();
	if (entries.length > 0) {
		const loaded = storeRef.load(entries[0].id);
		if (loaded.ok) {
			loadBoard(loaded.board);
			setStatus(`Dernier schéma chargé : « ${loaded.board.name} ».`);
		}
	}
};

void appRef;

// Exposition globale pour le HTML (module inline).
(window as unknown as { startTacticUI: typeof startTacticUI }).startTacticUI =
	startTacticUI;
