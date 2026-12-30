import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { agentFor } from "./agent.ts";
import { buildWeb, type Instance, isReady, start, stop } from "./instance.ts";
import { heading, launchPlan } from "./samples.ts";

const HOME = join(import.meta.dirname, "../.verify/app");
const STATE = join(HOME, "instance.json");

const running = async (): Promise<Instance | undefined> => {
  const saved = await readFile(STATE, "utf8").catch(() => undefined);
  if (saved === undefined) return undefined;
  const instance: Instance = JSON.parse(saved);
  return (await isReady(instance.url)) ? instance : undefined;
};

const up = async () => {
  const existing = await running();
  if (existing !== undefined) {
    await buildWeb(HOME);
    return console.log(`Up to date at ${existing.url}`);
  }
  await rm(HOME, { recursive: true, force: true });
  await mkdir(HOME, { recursive: true });
  const instance = await start(HOME);
  await writeFile(STATE, JSON.stringify(instance));
  const agent = agentFor({ url: instance.url });
  await agent.create("Onboarding checklist", heading("Onboarding checklist"));
  const plan = await agent.create("Launch plan", launchPlan);
  console.log(`List: ${instance.url}\nPage: ${instance.url}/a/${plan.id}\nLog:  ${instance.log}`);
};

const status = async () => {
  const instance = await running();
  if (instance === undefined) {
    process.exitCode = 1;
    return console.log("Not running. Start it with: pnpm run app up");
  }
  console.log(`Running at ${instance.url}`);
};

const down = async () => {
  const instance = await running();
  if (instance === undefined) return console.log("Not running");
  stop(instance);
  await rm(STATE);
  console.log("Stopped");
};

const commands: Record<string, () => Promise<void>> = { up, status, down };
const command = commands[process.argv[2] ?? ""];
if (command === undefined) {
  console.log("Usage: pnpm run app up|status|down");
  process.exitCode = 1;
} else {
  await command();
}
