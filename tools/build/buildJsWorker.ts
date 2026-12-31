import { build } from "rolldown";
import { parentPort, workerData } from "node:worker_threads";
import { rolldownConfig } from "../lib/rolldownConfig.ts";
import type { Sport } from "../lib/getSport.ts";
import type { JsonHashes } from "../lib/jsonUrls.ts";

const LODASH_BLACKLIST = [/^lodash$/, /^lodash-es/, /^lodash\//];

const BLACKLIST = {
	// "/src/worker/" et non "/worker" : les sous-chemins "workers/" de
	// dependances tierces (ex. pixi.js assets loader) ne doivent pas matcher.
	ui: [...LODASH_BLACKLIST, /\/src\/worker\//],
	worker: [...LODASH_BLACKLIST, /\/ui/, /^react/],
};

const buildFile = async (
	sport: Sport,
	name: "ui" | "worker",
	versionNumber: string,
	jsonHashes: JsonHashes,
) => {
	let modulepreloadFilenames: string[] | undefined;
	const config = rolldownConfig(sport, name, {
		nodeEnv: "production",
		blacklistOptions: BLACKLIST[name],
		jsonHashes,
		versionNumber,
		onModulepreloadFilenames: (filenames) => {
			modulepreloadFilenames = filenames;
		},
	});
	await build(config);

	if (modulepreloadFilenames === undefined) {
		throw new Error(`modulepreloadFilenames is undefined for ${name}`);
	}

	parentPort!.postMessage(modulepreloadFilenames);
};

const { name, sport, versionNumber, jsonHashes } = workerData;

await buildFile(sport, name, versionNumber, jsonHashes);
