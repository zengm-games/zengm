import { assert, test } from "vitest";
import { applyRealTeamInfo } from "./applyRealTeamInfo.ts";
import {
	NBA_REAL_TEAM_INFO_SEASON,
	NBA_TEAMS,
	defaultRealTeamInfo,
	getNbaTeam,
} from "./nbaTeams.ts";

test("30 equipes NBA 2026-27, identifiants et ressources uniques", () => {
	assert.strictEqual(NBA_TEAMS.length, 30);
	assert.strictEqual(new Set(NBA_TEAMS.map((t) => t.key)).size, 30);
	assert.strictEqual(new Set(NBA_TEAMS.map((t) => t.srID)).size, 30);
	assert.strictEqual(new Set(NBA_TEAMS.map((t) => t.abbrev)).size, 30);
	for (const t of NBA_TEAMS) {
		assert.strictEqual(t.courtUrl, `/img/courts/${t.key.toLowerCase()}.webp`);
		assert.strictEqual(t.logoUrl, `/img/nba-logos/${t.key}.svg`);
	}
});

test("defaultRealTeamInfo applique noms, couleurs et logos a partir de 2026-27", () => {
	assert.strictEqual(NBA_REAL_TEAM_INFO_SEASON, 2027);
	const team: any = {
		srID: "BOS",
		abbrev: "BOS",
		region: "Boston",
		name: "Massacre",
		colors: ["#ffffff", "#e70000", "#003188"],
	};
	// Avant 2026-27, aucune surcharge.
	assert.strictEqual(applyRealTeamInfo(team, defaultRealTeamInfo, 2026), false);
	assert.strictEqual(team.name, "Massacre");

	// A partir de 2026-27 (saison BBGM 2027) : Celtics.
	assert.strictEqual(applyRealTeamInfo(team, defaultRealTeamInfo, 2027), true);
	assert.strictEqual(team.region, "Boston");
	assert.strictEqual(team.name, "Celtics");
	assert.strictEqual(team.abbrev, "BOS");
	assert.deepStrictEqual(team.colors, ["#007a33", "#ba9653", "#000000"]);
	assert.strictEqual(team.imgURL, "/img/nba-logos/BOS.svg");
});

test("getNbaTeam identifie les vraies equipes et leur parquet", () => {
	const suns = getNbaTeam({ region: "Phoenix", name: "Suns", abbrev: "PHX" });
	assert.ok(suns);
	assert.strictEqual(suns?.courtUrl, "/img/courts/phx.webp");
	assert.strictEqual(suns?.srID, "PHO");

	const clippers = getNbaTeam({ region: "Los Angeles", name: "Clippers" });
	assert.strictEqual(clippers?.courtUrl, "/img/courts/lac.webp");
	// Une equipe fictive d'une ville avec plusieurs franchises n'herite pas d'un parquet NBA.
	assert.strictEqual(
		getNbaTeam({ region: "Los Angeles", name: "Lowriders" }),
		undefined,
	);
	// Une equipe fictive d'une ville avec une seule franchise retombe sur le parquet de cette ville.
	assert.strictEqual(
		getNbaTeam({ region: "Atlanta", name: "Gold Club" })?.courtUrl,
		"/img/courts/atl.webp",
	);
});
