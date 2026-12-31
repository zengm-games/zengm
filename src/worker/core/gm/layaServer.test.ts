import { afterEach, assert, beforeEach, test, vi } from "vitest";
import type { LayaGmContext } from "../../../common/layaGm.ts";
import {
	layaDecideBatch,
	layaScoreBatch,
	probeLayaServer,
	resetLayaServerStateForTests,
} from "./layaServer.ts";

const context = (teamId: number): LayaGmContext => ({
	schema: "zengm2d.gm-context.v1",
	teamId,
	abbrev: `T${teamId}`,
	record: { wins: 50, losses: 18 },
	winPct: 0.735,
	gamesLeft: 14,
	finances: {
		capSpace: 12000,
		payroll: 148000,
		luxuryTaxLine: 168000,
		overTax: false,
	},
	roster: {
		size: 14,
		avgAge: 27,
		coreAge: 27.8,
		starOvr: 70,
		injuredCount: 0,
		draftPicksNext: 2,
	},
	phase: "regular",
	seed: 0,
});

const PING_OK = {
	ok: true,
	ready: true,
	backend: "laya",
	modelVersion: "aac6fef/laya-multilingual-mlx",
	adapterVersion: "laya-gm-adapter-1.0.0",
	loadError: null,
	loadSeconds: 1.7,
};

beforeEach(() => {
	resetLayaServerStateForTests();
});

afterEach(() => {
	vi.unstubAllGlobals();
});

test("serveur absent : sonde null et decideBatch null, sans exception", async () => {
	vi.stubGlobal(
		"fetch",
		vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
	);
	assert.equal(await probeLayaServer(), null);
	assert.equal(await layaDecideBatch([context(0)], "test"), null);
	assert.equal(await layaScoreBatch([{ id: "s1", text: "x" }], {}), null);
});

test("serveur present : les reponses /decide sont transmises", async () => {
	const fetchMock = vi.fn((url: any) => {
		const path = String(url).replace(/^https?:\/\/[^/]+/, "");
		if (path === "/ping") {
			return Promise.resolve({
				ok: true,
				json: () => Promise.resolve(PING_OK),
			});
		}
		if (path === "/decide") {
			return Promise.resolve({
				ok: true,
				json: () =>
					Promise.resolve({
						answers: [
							{
								teamId: 0,
								decision: { schema: "zengm2d.gm-decision.v1", decision: {} },
							},
						],
					}),
			});
		}
		return Promise.reject(new Error(`unexpected url ${url}`));
	});
	vi.stubGlobal("fetch", fetchMock);

	const answers = await layaDecideBatch([context(0)], "test");
	assert.equal(answers?.length, 1);
	assert.equal(answers![0]!.teamId, 0);

	// La sonde est memoisee : pas de second appel /ping.
	const pingCalls = fetchMock.mock.calls.filter(([url]) =>
		String(url).endsWith("/ping"),
	);
	assert.equal(pingCalls.length, 1);
});

test("erreur HTTP sur /decide : repli null et sonde reinitialisee", async () => {
	vi.stubGlobal(
		"fetch",
		vi.fn((url: any) => {
			const path = String(url).replace(/^https?:\/\/[^/]+/, "");
			if (path === "/ping") {
				return Promise.resolve({
					ok: true,
					json: () => Promise.resolve(PING_OK),
				});
			}
			return Promise.resolve({
				ok: false,
				status: 500,
				json: () => Promise.resolve({ error: "boom" }),
			});
		}),
	);

	assert.equal(await layaDecideBatch([context(0)], "test"), null);

	// Apres l'echec, la sonde revient indisponible sans refetch immediat.
	assert.equal(await probeLayaServer(), null);
});
