import { env } from "cloudflare:workers";
import { expect, test, vi } from "vitest";
import { createApp } from "../src/server/app.ts";
import { takePictures } from "../src/server/camera.ts";
import { agentFor } from "../verify/agent.ts";
import { APP, options } from "./options.ts";

const { DB, FILES } = env;

const agentWith = (parts: { db?: Partial<D1Database>; files?: Partial<R2Bucket> }) => {
  const app = createApp({
    ...options,
    db: { prepare: DB.prepare.bind(DB), batch: DB.batch.bind(DB), ...parts.db } as D1Database,
    files: { put: FILES.put.bind(FILES), get: FILES.get.bind(FILES), ...parts.files } as R2Bucket,
  });
  return agentFor({
    url: APP,
    fetch: (url, init) => app.agent(new Request(url, init as RequestInit<never>), "alice@example.com"),
  });
};

test("a save that landed is never reported as failed, even when it can't be checked", async () => {
  const agent = agentWith({ files: { get: () => Promise.reject(new Error("Storage is down")) } });
  const saved = await agent.create("Plan", { "index.html": "<p>Hi</p>" });
  expect(saved.save).toBe(1);
  expect(saved.problems).toEqual([expect.stringContaining("It was saved")]);
});

test("a file whose bytes are missing is an error, not an empty file", async () => {
  const { id } = await agentWith({}).create("Plan", { "index.html": "<p>Hi</p>" });
  const agent = agentWith({ files: { get: (async () => null) as unknown as R2Bucket["get"] } });
  expect(await agent.refusal("read_artifact", { id, paths: ["index.html"] })).toContain("internal server error");
});

test("an agent reads every file from one save, even while another save lands", async () => {
  const writer = agentWith({});
  const old = { "index.html": "old", "notes.txt": "old" };
  const plan = await writer.create("Plan", old);
  let isSaving = false;
  const agent = agentWith({
    files: {
      get: (async (key: string) => {
        if (!isSaving) {
          isSaving = true;
          await writer.save(plan, { "index.html": "newer", "notes.txt": "newer" });
        }
        return FILES.get(key);
      }) as R2Bucket["get"],
    },
  });
  const read = await agent.call("read_artifact", { id: plan.id, paths: Object.keys(old) });
  expect(isSaving).toBe(true);
  expect(read).toMatchObject({
    save: 1,
    files: Object.entries(old).map(([path, text]) => ({ path, text, size: text.length })),
  });
});

test("a save that breaks the rules is refused before anything is stored", async () => {
  const put = vi.fn<R2Bucket["put"]>();
  const agent = agentWith({ files: { put } });
  const many = Object.fromEntries(Array.from({ length: 200 }, (_, at) => [`${at}.txt`, "x"]));
  for (const files of [{ ...many, "index.html": "x" }, { "notes.txt": "x" }, { "index.html": "x", "../a.txt": "x" }]) {
    await expect(agent.create("Plan", files)).rejects.toThrow("refused");
  }
  expect(put).not.toHaveBeenCalled();
});

test("a browser that stops answering is closed, not left running", async () => {
  vi.useFakeTimers();
  try {
    const { 0: ours, 1: theirs } = new WebSocketPair();
    const said: Array<string> = [];
    theirs.accept();
    theirs.addEventListener("message", ({ data }) => said.push(String(data)));
    const browser = {
      fetch: async (_: unknown, init?: RequestInit) =>
        init?.method === "POST"
          ? Response.json({ sessionId: "one" })
          : new Response(null, { status: 101, webSocket: ours }),
    } as unknown as Fetcher;
    const view = { page: "", width: 390, height: 844, perPicture: 900, scale: 1, remarks: () => [] };
    const looking = takePictures(browser, { address: `${APP}/`, view, from: 0 }).catch(String);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await looking).toContain("too long");
    await vi.waitFor(() => expect(said.at(-1)).toContain("Browser.close"));
  } finally {
    vi.useRealTimers();
  }
});
