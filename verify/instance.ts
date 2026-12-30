import { type ChildProcess, execFile, spawn } from "node:child_process";
import { mkdir, open } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const ROOT = join(import.meta.dirname, "..");
const VITE = join(ROOT, "node_modules/.bin/vite");
const WRANGLER = join(ROOT, "node_modules/.bin/wrangler");
const run = promisify(execFile);
const READY_WITHIN_MS = 45_000;

export interface Instance {
  readonly url: string;
  readonly port: number;
  readonly pid: number;
  readonly log: string;
}

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer().once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => (typeof address === "object" && address !== null ? resolve(address.port) : reject(address)));
    });
  });

export const isReady = async (url: string) => {
  try {
    const [api, page] = await Promise.all([fetch(`${url}/api/artifacts`), fetch(url)]);
    return api.ok && page.ok;
  } catch {
    return false;
  }
};

const waitUntilReady = async (child: ChildProcess, instance: Instance) => {
  const deadline = Date.now() + READY_WITHIN_MS;
  while (Date.now() < deadline) {
    if (await isReady(instance.url)) return;
    if (child.exitCode !== null) throw new Error(`artifax stopped while starting. Read ${instance.log}`);
    await sleep(100);
  }
  stop(instance);
  throw new Error(`artifax wasn't ready after ${READY_WITHIN_MS / 1000}s. Read ${instance.log}`);
};

const webIn = (directory: string) => join(directory, "web");

export const buildWeb = (directory: string) =>
  run(VITE, ["build", "--bypass-lock", "--emptyOutDir", "--outDir", webIn(directory)], { cwd: ROOT });

export const start = async (directory: string): Promise<Instance> => {
  const data = join(directory, "data");
  await mkdir(data, { recursive: true });
  await Promise.all([
    buildWeb(directory),
    run(WRANGLER, ["d1", "migrations", "apply", "DB", "--local", "--persist-to", data], {
      cwd: ROOT,
      env: { ...process.env, CI: "1" },
    }),
  ]);
  const port = await freePort();
  const log = join(directory, "server.log");
  const output = await open(log, "w");
  const child = spawn(
    WRANGLER,
    [
      "dev",
      "--assets",
      webIn(directory),
      "--port",
      String(port),
      "--inspector-port",
      "0",
      "--persist-to",
      data,
      "--show-interactive-dev-session=false",
    ],
    { cwd: ROOT, detached: true, stdio: ["ignore", output.fd, output.fd] },
  );
  await output.close();
  if (child.pid === undefined) throw new Error("wrangler didn't start. Run pnpm install");
  const instance = { url: `http://localhost:${port}`, port, pid: child.pid, log };
  await waitUntilReady(child, instance);
  child.unref();
  return instance;
};

export const stop = ({ pid }: Pick<Instance, "pid">) => {
  try {
    process.kill(-pid, "SIGTERM");
    return true;
  } catch {
    return false;
  }
};
