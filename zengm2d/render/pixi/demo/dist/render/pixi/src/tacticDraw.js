/**
 * Couche dessin tactique : fleches typees, trace libre, zones, texte, gomme.
 * Chaque element est un `Graphics` + interactif (selection, suppression).
 */
import { Container, Graphics, Text, TextStyle } from "pixi.js";
                                                    
import { REF_THEME } from "./theme.js";

                      
	          
	                
	                  
	                
	                      
	         
	        
	         
	          

export const ARROW_STYLE         
	       
	                                                                             
  = {
	passe: {
		color: 0xffd166,
		dash: [14, 10],
		head: 12,
		width: 3,
		label: "Passe",
	},
	dribble: { color: 0x7ee081, dash: [], head: 10, width: 3, label: "Dribble" },
	ecran: { color: 0xff6b6b, dash: [4, 6], head: 0, width: 5, label: "Écran" },
	deplacement: {
		color: 0x8ec5ff,
		dash: [],
		head: 12,
		width: 3,
		label: "Déplacement",
	},
};

                             
	                 
  

const teamColor = (
	team              ,
	teams                                            ,
)         => {
	if (team === null) {
		return REF_THEME.lineBright;
	}
	return parseInt(teams[team].primary.replace("#", ""), 16);
};

/**
 * Trace une polyligne, pleine ou pointillee. Le Graphics de Pixi v8 ne connait
 * pas de motif `dash` : c'est le tracé qui doit decouper le chemin en traits.
 */
const strokePath = (
	g          ,
	pts                                 ,
	style                                                 ,
	pattern           = [],
)       => {
	if (pts.length < 2) {
		return;
	}
	if (pattern.length === 0) {
		g.moveTo(pts[0].x, pts[0].y);
		for (let i = 1; i < pts.length; i++) {
			g.lineTo(pts[i].x, pts[i].y);
		}
		g.stroke(style);
		return;
	}
	const cycle = pattern.reduce((total, length) => total + length, 0);
	const step = Math.max(1, style.width * 0.5);
	let travelled = 0;
	let penDown = false;
	for (let i = 1; i < pts.length; i++) {
		const a = pts[i - 1];
		const b = pts[i];
		const length = Math.hypot(b.x - a.x, b.y - a.y);
		for (let s = 0; s <= length; s += step) {
			const t = length === 0 ? 0 : s / length;
			const phase = travelled % cycle;
			let acc = 0;
			let drawn = false;
			for (let k = 0; k < pattern.length; k++) {
				acc += pattern[k];
				if (phase < acc) {
					drawn = k % 2 === 0;
					break;
				}
			}
			if (drawn) {
				if (penDown) {
					g.lineTo(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
				} else {
					g.moveTo(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
					penDown = true;
				}
			} else {
				penDown = false;
			}
			travelled += Math.min(step, length - s);
		}
	}
	g.stroke(style);
};

/** Rend (ou re-rend) un element du modele dans le calque. */
export const renderElement = (
	element             ,
	container           ,
	teams                                            ,
	scale        ,
	selected         ,
)           => {
	// Re-creation simple : les elements sont peu nombreux (< 200).
	const old = container.getChildByName(element.id);
	if (old) {
		old.destroy({ children: true });
	}
	const g = new Graphics();
	g.name = element.id;
	const color = teamColor(element.team, teams);
	if (element.kind === "fleche") {
		const style = ARROW_STYLE[element.arrow];
		const pts = element.points;
		if (pts.length >= 2) {
			strokePath(
				g,
				pts.map((point) => ({ x: point.x * scale, y: point.y * scale })),
				{ color: style.color, width: style.width, alpha: 0.95 },
				style.dash,
			);
			const last = pts[pts.length - 1];
			const prev = pts[pts.length - 2];
			const angle = Math.atan2(last.y - prev.y, last.x - prev.x);
			if (style.head > 0) {
				const head = style.head;
				g.moveTo(last.x * scale, last.y * scale);
				g.lineTo(
					last.x * scale - head * Math.cos(angle - 0.45),
					last.y * scale - head * Math.sin(angle - 0.45),
				);
				g.moveTo(last.x * scale, last.y * scale);
				g.lineTo(
					last.x * scale - head * Math.cos(angle + 0.45),
					last.y * scale - head * Math.sin(angle + 0.45),
				);
				g.stroke({ color: style.color, width: style.width, alpha: 0.95 });
			}
			if (element.arrow === "dribble") {
				// Cercle de possession au depart du dribble
				g.circle(pts[0].x * scale, pts[0].y * scale, 6).stroke({
					color: style.color,
					width: 2,
				});
			}
		}
	} else if (element.kind === "libre") {
		g.moveTo(element.points[0].x * scale, element.points[0].y * scale);
		for (const point of element.points.slice(1)) {
			g.lineTo(point.x * scale, point.y * scale);
		}
		g.stroke({ color, width: 3, alpha: 0.9 });
	} else if (element.kind === "zone") {
		g.rect(
			element.x * scale,
			element.y * scale,
			element.w * scale,
			element.h * scale,
		)
			.fill({ color, alpha: 0.18 })
			.stroke({ color, width: 2.5, alpha: 0.9 });
	} else if (element.kind === "texte") {
		const text = new Text({
			text: element.text,
			style: new TextStyle({
				fontFamily: "system-ui, sans-serif",
				fontSize: Math.max(13, scale * 0.5),
				fontWeight: "600",
				fill: color,
			}),
		});
		text.name = `${element.id}:label`;
		text.position.set(element.x * scale, element.y * scale);
		container.addChild(g, text);
		if (selected) {
			drawSelection(g, element, scale);
		}
		return g;
	}
	if (selected) {
		drawSelection(g, element, scale);
	}
	container.addChild(g);
	return g;
};

const drawSelection = (
	g          ,
	element             ,
	scale        ,
)       => {
	// Cadre pointille autour de l'element selectionne.
	const bounds = elementBounds(element, scale);
	const { x, y, w, h } = bounds;
	strokePath(
		g,
		[
			{ x, y },
			{ x: x + w, y },
			{ x: x + w, y: y + h },
			{ x, y: y + h },
			{ x, y },
		],
		{ color: 0xffffff, width: 1.5, alpha: 0.9 },
		[6, 5],
	);
};

export const elementBounds = (
	element             ,
	scale        ,
)                                                 => {
	if (element.kind === "zone") {
		return {
			x: element.x * scale,
			y: element.y * scale,
			w: element.w * scale,
			h: element.h * scale,
		};
	}
	if (element.kind === "texte") {
		return {
			x: element.x * scale - 4,
			y: element.y * scale - 18,
			w: element.text.length * scale * 0.28 + 8,
			h: scale * 0.6 + 6,
		};
	}
	const xs = element.points.map((p) => p.x * scale);
	const ys = element.points.map((p) => p.y * scale);
	const minX = Math.min(...xs);
	const minY = Math.min(...ys);
	return {
		x: minX - 8,
		y: minY - 8,
		w: Math.max(...xs) - minX + 16,
		h: Math.max(...ys) - minY + 16,
	};
};

/** Point d'ancrage (metres) d'un element, pour le deplacement. */
export const elementAnchor = (
	element             ,
)                           => {
	if (element.kind === "zone") {
		return { x: element.x, y: element.y };
	}
	if (element.kind === "texte") {
		return { x: element.x, y: element.y };
	}
	return element.points[0];
};

/** Deplace un element par (dx, dy) en metres. */
export const translateElement = (
	element             ,
	dx        ,
	dy        ,
)       => {
	if (element.kind === "zone" || element.kind === "texte") {
		element.x += dx;
		element.y += dy;
	} else {
		for (const point of element.points) {
			point.x += dx;
			point.y += dy;
		}
	}
};

/** Hit-test : l'element est-il touche au point (metres) ? */
export const hitElement = (
	element             ,
	x        ,
	y        ,
	scale        ,
)          => {
	const tolerance = 0.6;
	if (element.kind === "zone") {
		return (
			x >= element.x - tolerance &&
			x <= element.x + element.w + tolerance &&
			y >= element.y - tolerance &&
			y <= element.y + element.h + tolerance
		);
	}
	if (element.kind === "texte") {
		const bounds = elementBounds(element, scale);
		return (
			x >= bounds.x / scale - tolerance &&
			x <= (bounds.x + bounds.w) / scale + tolerance &&
			y >= bounds.y / scale - tolerance &&
			y <= (bounds.y + bounds.h) / scale + tolerance
		);
	}
	for (const point of element.points) {
		if (Math.hypot(point.x - x, point.y - y) <= tolerance) {
			return true;
		}
	}
	// Segments : distance point-segment
	for (let i = 0; i < element.points.length - 1; i++) {
		const a = element.points[i];
		const b = element.points[i + 1];
		const dx = b.x - a.x;
		const dy = b.y - a.y;
		const lengthSq = dx * dx + dy * dy;
		const t =
			lengthSq === 0
				? 0
				: Math.max(
						0,
						Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / lengthSq),
					);
		if (Math.hypot(a.x + t * dx - x, a.y + t * dy - y) <= tolerance) {
			return true;
		}
	}
	return false;
};

/** Gomme : supprime tous les elements touches par un tracé libre. */
export const eraseAt = (
	elements               ,
	points                                 ,
	scale        ,
)                => {
	return elements.filter(
		(element) =>
			!points.some((point) => hitElement(element, point.x, point.y, scale)),
	);
};
