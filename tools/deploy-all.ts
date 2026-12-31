import { deploy, getDeploySubdomain } from "./lib/deploy.ts";
import { getDeployVersionNumber } from "./lib/getDeployVersionNumber.ts";
import { SPORTS } from "./lib/getSport.ts";

const subdomain = getDeploySubdomain();
const versionNumber = await getDeployVersionNumber();

for (const sport of SPORTS) {
	await deploy(sport, subdomain, versionNumber);
}
