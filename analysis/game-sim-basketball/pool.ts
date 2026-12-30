import { mkdtemp, rm } from "node:fs/promises";
import { availableParallelism, tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { bundle } from "./bundle.ts";
import type { Task } from "./types.ts";

export const root = path.join(import.meta.dirname, "../..");

export const DEFAULT_NUM_THREADS = Math.min(
	8,
	Math.max(1, availableParallelism() - 1),
);

const DEFAULT_WORKER_URL = new URL("worker.ts", import.meta.url);

// Other workers have other types of tasks, like the one that makes real player ratings in bbgm-rosters
export class Pool<WorkerTask extends { type: string } = Task> {
	private readonly idle: Worker[] = [];
	private readonly queue: {
		task: WorkerTask;
		resolve: (result: any) => void;
	}[] = [];
	private readonly workers = new Set<Worker>();
	private readonly bundleUrl: string;
	private readonly workerUrl: URL;
	private readonly onProgress: (done: number, total: number) => void;
	private readonly failed = Promise.withResolvers<never>();
	private done = 0;
	private total = 0;

	constructor(
		bundlePath: string,
		workerUrl: URL,
		numThreads: number,
		onProgress: (done: number, total: number) => void,
	) {
		this.workerUrl = workerUrl;
		this.bundleUrl = pathToFileURL(bundlePath).href;
		this.onProgress = onProgress;
		for (let i = 0; i < numThreads; i++) {
			this.idle.push(this.createWorker());
		}
	}

	private createWorker() {
		const worker = new Worker(this.workerUrl, {
			workerData: { bundleUrl: this.bundleUrl },
		});
		worker.on("error", this.failed.reject);
		this.workers.add(worker);
		return worker;
	}

	private replaceWorker(worker: Worker) {
		this.workers.delete(worker);
		void worker.terminate();
		return this.createWorker();
	}

	// Run a function that uses this pool, and stop right away if any task fails
	async use(callback: (pool: Pool<WorkerTask>) => Promise<void>) {
		await Promise.race([callback(this), this.failed.promise]);
	}

	run<T>(task: WorkerTask) {
		this.total += 1;
		return new Promise<T>((resolve) => {
			this.queue.push({ task, resolve });
			this.next();
		});
	}

	private next() {
		const idleWorker = this.idle.pop();
		if (!idleWorker) {
			return;
		}
		const job = this.queue.shift();
		if (!job) {
			this.idle.push(idleWorker);
			return;
		}

		// These leave a big league in memory, and only work in a new worker
		const needsNewWorker = job.task.type === "careers";
		const worker = needsNewWorker ? this.replaceWorker(idleWorker) : idleWorker;

		let jobProgress = 0;
		const updateProgress = (progress: number) => {
			this.done += progress - jobProgress;
			jobProgress = progress;
			this.onProgress(this.done, this.total);
		};

		const onMessage = ({ error, progress, result }: any) => {
			if (error) {
				this.failed.reject(error);
				return;
			}
			if (progress !== undefined) {
				updateProgress(progress);
				return;
			}
			worker.off("message", onMessage);
			job.resolve(result);
			updateProgress(1);
			this.idle.push(needsNewWorker ? this.replaceWorker(worker) : worker);
			this.next();
		};
		worker.on("message", onMessage);
		worker.postMessage(job.task);
	}

	async close() {
		await Promise.all(Array.from(this.workers, (worker) => worker.terminate()));
	}
}

const showProgress = (done: number, total: number) => {
	if (process.stderr.isTTY) {
		process.stderr.write(
			done > total - 0.001
				? "\r\u001B[K"
				: `\rFinished ${done.toFixed(1)}/${total} tasks`,
		);
	}
};

// Bundle the source code, start some threads, and clean up at the end
export const usePool = async <WorkerTask extends { type: string } = Task>(
	numThreads: number,
	callback: (pool: Pool<WorkerTask>) => Promise<void>,
	{
		sourceRoot = root,
		workerUrl = DEFAULT_WORKER_URL,
	}: {
		// Where to find the source code to run. The default is this repo.
		sourceRoot?: string;
		workerUrl?: URL;
	} = {},
) => {
	const dir = await mkdtemp(path.join(tmpdir(), "game-sim-basketball-"));
	let pool: Pool<WorkerTask> | undefined;
	try {
		pool = new Pool(
			await bundle(sourceRoot, dir, { isOtherBranch: sourceRoot !== root }),
			workerUrl,
			numThreads,
			showProgress,
		);
		await pool.use(callback);
	} finally {
		await pool?.close();
		await rm(dir, { recursive: true, force: true });
	}
};
