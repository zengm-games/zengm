import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { root } from "./pool.ts";

// Advanced stats have to be calculated the same way in both runs, otherwise it's not a fair comparison. This matters because BPM has a bug on master, which makes players look more different than they really are.
const ALWAYS_CURRENT = ["src/worker/util/advStats.basketball.ts"];

// Generated files that aren't in git, but the code needs them to exist. This is only used for uploading league files, so it doesn't matter that it's from the current branch.
const GENERATED = ["build/files/league-schema.json"];

const run = async (command: string, args: string[]) => {
	const { stdout } = await promisify(execFile)(command, args, { cwd: root });
	return stdout.trim();
};

/**
 * Run a function with a temporary copy of the files from another git branch or commit. This doesn't change anything in the repo.
 */
export const useBranch = async (
	branch: string,
	callback: (sourceRoot: string, commit: string) => Promise<void>,
) => {
	const hash = await run("git", [
		"rev-parse",
		"--verify",
		`${branch}^{commit}`,
	]);
	const commit = await run("git", ["log", "-1", "--format=%h, %cs", hash]);

	const dir = await mkdtemp(path.join(tmpdir(), "game-sim-basketball-branch-"));
	try {
		const tarPath = path.join(dir, "branch.tar");
		await run("git", ["archive", "--output", tarPath, hash]);
		await run("tar", ["-xf", tarPath, "-C", dir]);
		await rm(tarPath);

		await symlink(
			path.join(root, "node_modules"),
			path.join(dir, "node_modules"),
		);
		for (const file of [...ALWAYS_CURRENT, ...GENERATED]) {
			await mkdir(path.dirname(path.join(dir, file)), { recursive: true });
			await copyFile(path.join(root, file), path.join(dir, file));
		}

		await callback(dir, commit);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
};
