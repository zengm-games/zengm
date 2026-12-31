import { execSync, spawn } from "node:child_process";
import { setTimeout } from "node:timers/promises";
import Cloudflare from "cloudflare";
import { readFile } from "node:fs/promises";
import { build } from "../build/build.ts";
import { bySport } from "./bySport.ts";
import { type Sport } from "./getSport.ts";

// test is basketball-gm.com only
const validSubdomains = ["beta", "play", "test"] as const;
type Subdomain = (typeof validSubdomains)[number];
const isSubdomain = (x: string): x is Subdomain => {
	return validSubdomains.includes(x as any);
};

const getCurrentBranch = () => {
	return execSync("git branch --show-current").toString().trim();
};

// Parse the subdomain from the CLI and confirm it's OK to deploy there. Call this before anything slow or interactive, so problems are caught early.
export const getDeploySubdomain = () => {
	const subdomain = process.argv[2] ?? "play";

	if (!isSubdomain(subdomain)) {
		throw new Error(
			`Invalid subdomain ${subdomain} - should be ${validSubdomains.join(
				"/",
			)} (default is play)`,
		);
	}

	if (subdomain === "play") {
		// Confirm we're on the master branch if we're deploying to prod
		const branch = getCurrentBranch();
		if (branch !== "master") {
			console.log(
				`Deploying to prod from a non-master branch (${branch}) is not allowed`,
			);
			process.exit(1);
		}
	}

	return subdomain;
};

const NUM_RETRIES = 10;
const mySpawn = async (command: string, args: string[]) => {
	for (let attempt = 0; attempt <= NUM_RETRIES; attempt++) {
		console.log(`${command} ${args.join(" ")}`);

		const exitCode = await new Promise<number | null>((resolve, reject) => {
			const cmd = spawn(command, args, { stdio: "inherit" });

			cmd.on("error", (error) => {
				reject(error);
			});
			cmd.on("close", (code) => {
				resolve(code);
			});
		});

		if (exitCode === 0) {
			// Success!
			return;
		}

		if (exitCode === 255 && attempt < NUM_RETRIES) {
			await setTimeout(2000);
			console.log(
				`Retrying after error code ${exitCode} (attempt #${attempt + 1})`,
			);
		} else {
			throw new Error(`child process exited with code ${exitCode}`);
		}
	}
};

export const deploy = async (
	sport: Sport,
	subdomain: Subdomain,
	versionNumber: string,
) => {
	const cloudflareConfig = JSON.parse(
		await readFile(
			new URL("../../../../.config/cloudflare.json", import.meta.url),
			"utf8",
		),
	);

	await build(sport, versionNumber);

	const domain = bySport(sport, {
		baseball: `${subdomain === "play" ? "" : "beta."}baseball.zengm.com`,
		basketball: `${subdomain}.basketball-gm.com`,
		football: `${subdomain}.football-gm.com`,
		hockey: `${subdomain === "play" ? "" : "beta."}hockey.zengm.com`,
	});

	console.log("");

	console.log(`Deploying to ${domain}...`);

	// Copy gen first, so index.html never links to partial file
	// .well-known is here because we never want to delete anything in it
	const copyAndKeep = ["gen", ".well-known"]; // MAKE SURE TO EXCLUDE FROM DELETION BELOW
	for (const folder of copyAndKeep) {
		await mySpawn("rsync", [
			"-hrl",
			`./build/${folder}/`,
			`jersch50@pdx1-shared-a3-10.dreamhost.com:/home/jersch50/${domain}/${folder}/`,
		]);
	}

	const excludes = [
		"--exclude",
		"/gen",
		"--exclude",
		"/.well-known",

		// For baseball and hockey
		"--exclude",
		"/old",
	];
	if (subdomain === "beta") {
		excludes.push("--exclude", "/sw.js*");
	}
	await mySpawn("rsync", [
		"-hrl",
		"--delete",
		...excludes,
		"./build/",
		`jersch50@pdx1-shared-a3-10.dreamhost.com:/home/jersch50/${domain}/`,
	]);

	if (subdomain !== "beta") {
		console.log("Invalidating Cloudflare cache...");

		const zone = cloudflareConfig.zones[sport];
		if (!zone) {
			throw new Error("Missing zone in Cloudflare config file");
		}

		const cloudflare = new Cloudflare({
			apiEmail: "jdscheff@gmail.com",
			apiKey: cloudflareConfig.apiKey,
		});

		const response = await cloudflare.cache.purge({
			zone_id: zone,
			purge_everything: true,
		});
		if (
			!response ||
			JSON.stringify(response) !== JSON.stringify({ id: zone })
		) {
			console.log("WEIRD RESPONSE FROM CLOUDFLARE:");
			console.log(response);
		}
	} else {
		console.log("No Cloudflare cache invalidation needed in beta");
	}

	console.log("\nDone!");
};
