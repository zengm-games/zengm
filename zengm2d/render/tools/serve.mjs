#!/usr/bin/env node
/** Serveur statique minimal pour la demonstration (aucune dependance). */
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const port = Number(process.argv[2] ?? process.env.PORT ?? 4173);
const types = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".mjs": "text/javascript; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".png": "image/png",
	".svg": "image/svg+xml",
};

const server = createServer((request, response) => {
	const url = new URL(request.url ?? "/", `http://localhost:${port}`);
	let path = normalize(decodeURIComponent(url.pathname)).replace(/^\/+/, "");
	if (path === "" || path.endsWith("/")) {
		path = `${path}render/demo/index.html`;
	}
	const file = join(root, path);
	if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) {
		response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
		response.end("404");
		return;
	}
	response.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
	response.end(readFileSync(file));
});

server.listen(port, () => {
	console.log(`zengm2d demo : http://localhost:${port}/render/demo/index.html`);
	console.log(`racine servie : ${root}`);
});
