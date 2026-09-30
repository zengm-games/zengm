import { beforeEach, assert, test } from "vitest";
import { PHASE, PHASE_TEXT } from "../../../common/constants.ts";
import { resetG } from "../../../test/helpers.ts";
import { g } from "../../util/index.ts";
import api from "../../api/index.ts";
import layaBridge from "./layaBridge.ts";
import {
	recordLayaPass,
	resetLayaLog,
	type LayaPassRecord,
} from "./layaLog.ts";

beforeEach(() => {
	resetG();
	resetLayaLog();
});

const makePass = (day: number): LayaPassRecord => ({
	timestamp: new Date(Date.UTC(2020, 0, day + 1)).toISOString(),
	season: 2016,
	day,
	phase: PHASE.REGULAR_SEASON,
	phaseText: PHASE_TEXT[PHASE.REGULAR_SEASON],
	teams: 2,
	decisions: [
		{
			tid: 1,
			abbrev: "T1",
			source: "laya",
			strategy: "rebuild",
			tradeFocus: "picks",
			capMove: "stand_pat",
			rotation: "develop_youth",
			changedStrategy: true,
		},
	],
});

test("layaBridge : le journal des decisions est expose au worker", () => {
	assert.ok(layaBridge);
	assert.deepEqual(layaBridge.getLog(), { passes: [], notices: [] });

	recordLayaPass(makePass(7));
	const log = layaBridge.getLog();
	assert.equal(log.passes.length, 1);
	assert.equal(log.passes[0]!.decisions[0]!.source, "laya");
});

test("api.main.getLayaGmLog : snapshot + etat du reglage (UI Tools > God Mode)", () => {
	Object.assign(g, { laya: "off" });
	assert.deepEqual(api.main.getLayaGmLog(), {
		passes: [],
		notices: [],
		enabled: false,
	});

	recordLayaPass(makePass(14));
	const result = api.main.getLayaGmLog();
	assert.equal(result.enabled, false);
	assert.equal(result.passes.length, 1);

	Object.assign(g, { laya: "on" });
	assert.equal(api.main.getLayaGmLog().enabled, true);
});
