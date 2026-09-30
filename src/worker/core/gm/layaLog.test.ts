import { beforeEach, assert, test } from "vitest";
import { PHASE, PHASE_TEXT } from "../../../common/constants.ts";
import {
	getLayaLog,
	LAYA_LOG_MAX_NOTICES,
	LAYA_LOG_MAX_PASSES,
	recordLayaNotice,
	recordLayaPass,
	resetLayaLog,
	type LayaPassRecord,
} from "./layaLog.ts";

beforeEach(() => {
	resetLayaLog();
});

const makePass = (day: number): LayaPassRecord => ({
	timestamp: new Date(Date.UTC(2020, 0, day + 1)).toISOString(),
	season: 2016,
	day,
	phase: PHASE.REGULAR_SEASON,
	phaseText: PHASE_TEXT[PHASE.REGULAR_SEASON],
	teams: 3,
	decisions: [],
});

test("journal vide au depart", () => {
	const log = getLayaLog();
	assert.deepEqual(log.passes, []);
	assert.deepEqual(log.notices, []);
});

test("les passes sont rendues de la plus recente a la plus ancienne", () => {
	recordLayaPass(makePass(7));
	recordLayaPass(makePass(14));

	const log = getLayaLog();
	assert.equal(log.passes.length, 2);
	assert.equal(log.passes[0]!.day, 14);
	assert.equal(log.passes[1]!.day, 7);
});

test("memoire bornee : on ne garde que les dernieres passes", () => {
	for (let i = 1; i <= 30; i += 1) {
		recordLayaPass(makePass(i * 7));
	}

	const log = getLayaLog();
	assert.equal(log.passes.length, LAYA_LOG_MAX_PASSES);
	assert.equal(log.passes[0]!.day, 30 * 7);
});

test("le snapshot ne fuite pas l'etat interne", () => {
	recordLayaPass(makePass(7));
	const log = getLayaLog();
	log.passes.length = 0;
	log.passes.push(makePass(999));

	assert.equal(getLayaLog().passes.length, 1);
	assert.equal(getLayaLog().passes[0]!.day, 7);
});

test("notices : dedoublonne les repetitions consecutives, borne la memoire", () => {
	recordLayaNotice("Serveur GM injoignable (jour 7)");
	recordLayaNotice("Serveur GM injoignable (jour 7)");
	assert.equal(getLayaLog().notices.length, 1);

	recordLayaNotice("Serveur GM injoignable (jour 14)");
	assert.equal(getLayaLog().notices.length, 2);
	assert.equal(
		getLayaLog().notices[0]!.text,
		"Serveur GM injoignable (jour 14)",
	);

	for (let i = 0; i < 50; i += 1) {
		recordLayaNotice(`incident ${i}`);
	}
	assert.equal(getLayaLog().notices.length, LAYA_LOG_MAX_NOTICES);
});

test("reset vide passes et notices (nouvelle ligue, tests)", () => {
	recordLayaPass(makePass(7));
	recordLayaNotice("incident");
	resetLayaLog();

	const log = getLayaLog();
	assert.deepEqual(log.passes, []);
	assert.deepEqual(log.notices, []);
});
