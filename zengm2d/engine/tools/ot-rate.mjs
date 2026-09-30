// Mesure du taux de prolongations par configuration (outil de diagnostic ponctuel).
import { simulateMatch } from "../src/simulation.ts";
import { NBA_CONFIG } from "../src/sportConfig.ts";
import { syntheticTeams } from "../tests/fixtures.ts";

const measure = (label, config, games) => {
	let overtime = 0;
	const margins = [];
	for (let index = 0; index < games; index++) {
		const result = simulateMatch({
			seed: `zengm2d:ot-rate:${index}`,
			...syntheticTeams(31, 60),
			config,
			recordTrajectory: "none",
		});
		if (result.overtimes > 0) {
			overtime++;
		}
		margins.push(Math.abs(result.score[0] - result.score[1]));
	}
	margins.sort((a, b) => a - b);
	console.log(
		`${label} — ${games} matchs : ${overtime} prolongations (${((100 * overtime) / games).toFixed(1)} %), ` +
			`marge mediane ${margins[Math.floor(games / 2)].toFixed(1)}, ` +
			`marges <= 2 pts : ${margins.filter((m) => m <= 2).length}`,
	);
};

measure("livree 4x12 min", NBA_CONFIG, Number(process.argv[2] ?? 200));
measure(
	"test   4x4  min",
	{ ...NBA_CONFIG, periodSeconds: 240 },
	Number(process.argv[2] ?? 200),
);
