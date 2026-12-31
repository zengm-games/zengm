import { deploy, getDeploySubdomain } from "./lib/deploy.ts";
import { getDeployVersionNumber } from "./lib/getDeployVersionNumber.ts";
import { getSport } from "./lib/getSport.ts";

const sport = getSport();
const subdomain = getDeploySubdomain();
const versionNumber = await getDeployVersionNumber();

await deploy(sport, subdomain, versionNumber);
