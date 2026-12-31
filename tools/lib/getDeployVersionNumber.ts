import { createInterface } from "node:readline/promises";
import { generateVersionNumber } from "../build/generateVersionNumber.ts";

// Print the version number and wait for confirmation before deploying, so there's time to prepare a release announcement
export const getDeployVersionNumber = async () => {
	const versionNumber = generateVersionNumber();

	console.log(`Version number: ${versionNumber}`);

	const rl = createInterface({
		input: process.stdin,
		output: process.stdout,
	});
	await rl.question("Press enter to deploy...");
	rl.close();

	return versionNumber;
};
