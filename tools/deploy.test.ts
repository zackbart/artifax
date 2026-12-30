import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { evalStack } from "alchemy/EvalStack";
import { inMemoryState } from "alchemy/State/InMemoryState";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import { ConfigProvider, Effect } from "effect";
import { beforeAll, expect, test } from "vitest";
import { artifax } from "../deploy/artifax.run.ts";

const settings = {
  ARTIFAX_APP_HOST: "artifax.example.com",
  ARTIFAX_SHARE_HOST: "share.example.com",
  ACCESS_TEAM_DOMAIN: "example.cloudflareaccess.com",
  ACCESS_AUD: "app-audience",
  CONNECTA_ACCESS_AUD: "connecta-audience",
  CONTENT_LINK_KEY: "k".repeat(32),
};

interface Planned {
  readonly resources: Record<string, { readonly Props: Record<string, unknown>; readonly RemovalPolicy?: string }>;
  readonly bindings: Record<
    string,
    ReadonlyArray<{ readonly sid: string; readonly data: { readonly bindings: ReadonlyArray<{ type: string }> } }>
  >;
}

const planned = (values: Record<string, string>) => {
  const stack = Alchemy.Stack("Artifax", { providers: Cloudflare.providers(), state: inMemoryState() }, artifax);
  return Effect.runPromise(
    evalStack(stack, (compiled) => Effect.succeed(compiled), { stage: "test" }).pipe(
      Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown(values)),
    ) as unknown as Effect.Effect<Planned>,
  );
};

beforeAll(() => {
  process.env["ALCHEMY_HOME"] = `${tmpdir()}/artifax-alchemy`;
  process.env["ALCHEMY_TELEMETRY_DISABLED"] = "1";
});

test("one Worker answers on both addresses and nowhere else", async () => {
  const { resources } = await planned(settings);
  expect(Object.keys(resources).toSorted()).toEqual(["Files", "Records", "Worker"]);
  expect(resources["Worker"]?.Props).toMatchObject({
    domain: { name: "artifax.example.com", aliases: ["share.example.com"] },
    workersDev: false,
    assets: { runWorkerFirst: true },
  });
  expect(resources["Worker"]?.Props["crons"]).toHaveLength(1);
});

test("taking artifax down leaves its records and files", async () => {
  const { resources } = await planned(settings);
  expect([resources["Records"]?.RemovalPolicy, resources["Files"]?.RemovalPolicy]).toEqual(["retain", "retain"]);
});

test("no deploy can drop the research databases, which live in the Worker", async () => {
  const { resources, bindings } = await planned(settings);
  expect(resources["Worker"]?.RemovalPolicy).toBe("protect");
  expect(bindings["Worker"]?.find(({ sid }) => sid === "RESEARCH")?.data.bindings).toEqual([
    expect.objectContaining({ type: "durable_object_namespace", className: "ResearchDatabase" }),
  ]);
});

test("the Worker gets everything it reads, and its link key stays secret", async () => {
  const worker = await readFile(new URL("../src/server/worker.ts", import.meta.url), "utf8");
  const wanted = [...worker.matchAll(/^ {2}readonly ([A-Z_]+):/gm)].map(([, name]) => name);
  const { bindings } = await planned(settings);
  const given = new Map(bindings["Worker"]?.map(({ sid, data }) => [sid, data.bindings[0]?.type]));
  expect(wanted.filter((name) => name !== undefined && name !== "ASSETS" && !given.has(name))).toEqual([]);
  expect(given.get("CONTENT_LINK_KEY")).toBe("secret_text");
});

test("the dashboard's audience is passed on only when there is one", async () => {
  const given = async (values: Record<string, string>) =>
    (await planned({ ...settings, ...values })).bindings["Worker"]?.some(({ sid }) => sid === "HQ_ACCESS_AUD");
  expect(await given({ HQ_ACCESS_AUD: "dashboard-audience" })).toBe(true);
  expect(await given({ HQ_ACCESS_AUD: "" })).toBe(false);
  expect(await given({})).toBe(false);
});

test("a missing setting, a short link key or one shared address stops it", async () => {
  const { ACCESS_AUD: _, ...unprotected } = settings;
  await expect(planned(unprotected)).rejects.toThrow("ACCESS_AUD");
  await expect(planned({ ...settings, CONTENT_LINK_KEY: "short" })).rejects.toThrow("at least 32");
  await expect(planned({ ...settings, ARTIFAX_SHARE_HOST: settings.ARTIFAX_APP_HOST })).rejects.toThrow("own address");
});
