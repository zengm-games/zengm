import { test } from "node:test";
import assert from "node:assert/strict";
import { CORNER_THREE_OFFSET, hoopMarkings } from "../src/courtLines.ts";

const COURT = {
	length: 28.65,
	width: 15.24,
	hoopInset: 1.575,
	threePointRadius: 7.24,
	paintDepth: 5.8,
	paintWidth: 4.9,
};

/** Points echantillonnes sur le balayage reellement rendu (convention angles croissants). */
const arcPoints = (side: 0 | 1, steps = 240) => {
	const m = hoopMarkings(side, COURT);
	const out: Array<{ x: number; y: number }> = [];
	for (let i = 0; i <= steps; i++) {
		const a =
			m.arc.startAngle + ((m.arc.endAngle - m.arc.startAngle) * i) / steps;
		out.push({
			x: m.arc.cx + m.arc.radius * Math.cos(a),
			y: m.arc.cy + m.arc.radius * Math.sin(a),
		});
	}
	return out;
};

test("l'arc a 3 points ne sort jamais du terrain, des deux cotes", () => {
	for (const side of [0, 1] as const) {
		const hors = arcPoints(side).filter(
			(p) =>
				p.x < -1e-6 ||
				p.x > COURT.length + 1e-6 ||
				p.y < -1e-6 ||
				p.y > COURT.width + 1e-6,
		);
		assert.deepEqual(
			hors,
			[],
			`cote ${side}: ${hors.length} point(s) hors du terrain`,
		);
	}
});

test("l'arc est le balayage mineur et rejoint exactement les lignes de corner", () => {
	for (const side of [0, 1] as const) {
		const m = hoopMarkings(side, COURT);
		const sweep = m.arc.endAngle - m.arc.startAngle;
		assert.ok(
			sweep > 0 && sweep < Math.PI,
			`cote ${side}: balayage de ${((sweep * 180) / Math.PI).toFixed(1)} deg`,
		);

		// Les deux extremites de l'arc tombent sur les segments de corner, a la
		// distance reglementaire des touches.
		const ys = [CORNER_THREE_OFFSET, COURT.width - CORNER_THREE_OFFSET];
		for (const angle of [m.arc.startAngle, m.arc.endAngle]) {
			const y = m.arc.cy + m.arc.radius * Math.sin(angle);
			const x = m.arc.cx + m.arc.radius * Math.cos(angle);
			assert.ok(
				ys.some((reference) => Math.abs(reference - y) < 1e-9),
				`cote ${side}: extremite d'arc a y=${y.toFixed(4)}, attendu ${ys.join(" ou ")}`,
			);
			assert.ok(
				m.corners.some(
					(c) => Math.abs(c.toX - x) < 1e-9 && Math.abs(c.y - y) < 1e-9,
				),
				`cote ${side}: extremite (${x.toFixed(4)}, ${y.toFixed(4)}) hors des corners`,
			);
		}
	}
});
