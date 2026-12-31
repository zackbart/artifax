import { env } from "cloudflare:workers";
import { expect, test } from "vitest";
import type { Anchor, Thread } from "../src/comments/model.ts";
import { createApp } from "../src/server/app.ts";
import { agentFor } from "../verify/agent.ts";
import { APP, options } from "./options.ts";

const app = createApp({
  ...options,
  assets: { fetch: async () => new Response("bridge") } as unknown as Fetcher,
  identify: async (request) => ({ ok: true, author: request.headers.get("x-test-user") ?? "alice@example.com" }),
});

const as = (author: string) =>
  agentFor({ url: APP, fetch: (url, init) => app.agent(new Request(url, init as RequestInit<never>), author) });

const call = (method: string, path: string, body?: unknown, author = "alice@example.com") =>
  app.fetch(
    new Request(`${APP}/api${path}`, {
      method,
      headers: { "content-type": "application/json", "x-test-user": author },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );

const PRICE: Anchor = {
  kind: "words",
  page: "index.html",
  selector: "#price",
  tag: "p",
  text: "$180",
  around: { before: "costs", after: "today" },
};

const create = () => as("alice@example.com").create("Pricing", { "index.html": '<p id="price">costs $180 today</p>' });

const comment = async (artifact: string, text = "Too high", author?: string) => {
  const response = await call("POST", `/artifacts/${artifact}/threads`, { anchor: PRICE, text }, author);
  expect(response.status).toBe(200);
  return response.json<Thread>();
};

const threadsOf = async (artifact: string) =>
  (await call("GET", `/artifacts/${artifact}/threads`)).json<Array<Thread>>();

test("a conversation keeps its place, its order and who said what", async () => {
  const { id } = await create();
  const first = await comment(id, "  Too high  ");
  await comment(id, "And add tax", "bob@example.com");
  await call("POST", `/threads/${first.id}/comments`, { text: "Agreed" }, "bob@example.com");
  await as("alice@example.com").call("reply_to_comment", { thread: first.id, text: "It's $160 now" });
  await as("agent:joe").call("reply_to_comment", { thread: first.id, text: "Checked" });

  const threads = await threadsOf(id);
  expect(threads.map((thread) => thread.comments[0]?.text)).toEqual(["Too high", "And add tax"]);
  expect(threads[0]).toMatchObject({ artifactId: id, anchor: PRICE, resolvedAt: null });
  expect(threads[0]?.comments).toMatchObject([
    { text: "Too high", createdBy: "alice@example.com", throughAgent: false },
    { text: "Agreed", createdBy: "bob@example.com", throughAgent: false },
    { text: "It's $160 now", createdBy: "alice@example.com", throughAgent: true },
    { text: "Checked", createdBy: "agent:joe", throughAgent: true },
  ]);
});

test("an agent sees open threads with the words they're about, and finished ones only when it asks", async () => {
  const { id } = await create();
  const [open, done] = [await comment(id, "Too high"), await comment(id, "Typo")];
  const alice = as("alice@example.com");
  const finished = { thread: done.id, text: "Fixed", resolved: true };
  expect(await alice.call("reply_to_comment", finished)).toMatchObject({ resolved: true });

  const about = { page: "index.html", selector: "#price", element: "p", words: "$180", around: PRICE.around };
  const comments = [{ by: "alice@example.com", text: "Too high" }];
  const { threads } = await alice.call<{ threads: Array<unknown> }>("list_comments", { id });
  expect(threads).toMatchObject([{ thread: open.id, about, comments }]);
  expect(threads).toHaveLength(1);
  const all = await alice.call<{ threads: Array<unknown> }>("list_comments", { id, resolved: true });
  expect(all.threads).toHaveLength(2);
  expect(all.threads[1]).toMatchObject({ comments: [{}, { by: "alice@example.com's agent" }] });
});

test("a person replying to a finished thread opens it again, and an agent chooses", async () => {
  const { id } = await create();
  const thread = await comment(id);
  const resolved = await call("PUT", `/threads/${thread.id}/resolved`, { resolved: true }, "bob@example.com");
  expect(await resolved.json()).toMatchObject({ resolvedBy: "bob@example.com", resolvedAt: expect.any(Number) });
  const replied = await call("POST", `/threads/${thread.id}/comments`, { text: "Not quite" });
  expect(await replied.json()).toMatchObject({ resolvedAt: null, resolvedBy: null });

  const joe = as("agent:joe");
  const answer = (more: object) => joe.call("reply_to_comment", { thread: thread.id, text: "Checked", ...more });
  expect(await answer({ resolved: true })).toMatchObject({ resolved: true });
  expect(await answer({})).toMatchObject({ resolved: true });
  expect(await answer({ resolved: false })).toMatchObject({ resolved: false });
  expect(await answer({})).toMatchObject({ resolved: false });
});

test("deleting an artifact deletes its comments and nobody else's", async () => {
  const [gone, kept] = [await create(), await create()];
  const [lost] = [await comment(gone.id), await comment(kept.id)];
  await as("alice@example.com").remove(gone);
  expect((await call("GET", `/artifacts/${gone.id}/threads`)).status).toBe(404);
  expect((await call("POST", `/threads/${lost.id}/comments`, { text: "Hello?" })).status).toBe(404);
  expect(await as("agent:joe").refusal("reply_to_comment", { thread: lost.id, text: "Hello?" })).toContain(
    "Call list_comments again",
  );
  expect(await threadsOf(kept.id)).toHaveLength(1);
  const left = await env.DB.prepare("SELECT count(*) AS n FROM comments WHERE thread_id = ?").bind(lost.id).first("n");
  expect(left).toBe(0);
});

test("empty, huge or misplaced comments are refused and nothing is stored", async () => {
  const { id } = await create();
  const bodies = [
    { anchor: PRICE, text: "   " },
    { anchor: PRICE, text: "x".repeat(4_001) },
    { anchor: { ...PRICE, page: "../secrets" }, text: "Hi" },
    { anchor: { ...PRICE, text: "x".repeat(1_001) }, text: "Hi" },
    { text: "Hi" },
  ];
  for (const body of bodies) {
    const { status } = await call("POST", `/artifacts/${id}/threads`, body);
    expect([400, 422]).toContain(status);
  }
  expect((await call("POST", "/artifacts/missing/threads", { anchor: PRICE, text: "Hi" })).status).toBe(404);
  expect((await call("PUT", "/threads/missing/resolved", { resolved: true })).status).toBe(404);
  expect(await threadsOf(id)).toEqual([]);
});

test("a comment keeps the view it was made on, and only ever something that starts with ? or #", async () => {
  const { id } = await create();
  const start = (view?: string) =>
    call("POST", `/artifacts/${id}/threads`, { anchor: { ...PRICE, ...(view !== undefined && { view }) }, text: "Hi" });
  const kept = ["?id=3", "#/stations", "?id=3#photos", "", undefined];
  for (const view of kept) expect((await start(view)).status).toBe(200);
  for (const view of ["javascript:alert(1)", "/elsewhere", "id=3", " ?id=3", `?${"x".repeat(2_000)}`]) {
    expect((await start(view)).status).toBe(400);
  }
  expect((await threadsOf(id)).map(({ anchor }) => anchor.view)).toEqual(kept);
  const { threads } = await as("agent:joe").call<{ threads: Array<{ about: object }> }>("list_comments", { id });
  expect(threads.map(({ about }) => ("view" in about ? about.view : undefined))).toEqual([
    "?id=3",
    "#/stations",
    "?id=3#photos",
    undefined,
    undefined,
  ]);
});

test("the pin script reaches every page a person opens, and never the file an agent reads", async () => {
  const { id } = await create();
  const { contentUrl } = await (await call("GET", `/artifacts/${id}`)).json<{ contentUrl: string }>();
  const served = await (await app.fetch(new Request(contentUrl))).text();
  expect(served).toBe('<script src="/bridge.js"></script><p id="price">costs $180 today</p>');
  const read = await as("agent:joe").call("read_artifact", { id, paths: ["index.html"] });
  expect(read).toMatchObject({ files: [{ text: '<p id="price">costs $180 today</p>' }] });
  const bridge = await app.fetch(new Request(new URL("/bridge.js", contentUrl)));
  expect(bridge.headers.get("access-control-allow-origin")).toBe("*");
});

test("a page with thousands of parts opens as fast as a small one", async () => {
  const { id } = await as("agent:joe").create("Long", {
    "index.html": `<!doctype html>${"<p>Hi <b>there</b></p>".repeat(20_000)}`,
  });
  const { contentUrl } = await (await call("GET", `/artifacts/${id}`)).json<{ contentUrl: string }>();
  const start = performance.now();
  expect(await (await app.fetch(new Request(contentUrl))).text()).toContain("/bridge.js");
  expect(performance.now() - start).toBeLessThan(1_000);
});

test("the pin script runs before anything the page does, however the page is written", async () => {
  const pages = {
    "head.html": [
      "\uFEFF<!DOCTYPE html>\n",
      "<html lang='en'><head><base href='https://example.com/'></head><h1>é</h1></html>",
    ],
    "bare.html": ["<!doctype html><!-- note -->", "<script>first()</script><h1>Hi</h1><!-- unclosed"],
    "words.html": ["", "Only words"],
    "odd.html": ['<?xml version="1.0"?>\n<!doctype html>\n<!-- a > b -->\n', "<!-- never closed <p>Hi</p>"],
  };
  const written = Object.entries(pages).map(([path, parts]) => [path, parts.join("")]);
  const { id } = await as("agent:joe").create("Pages", { "index.html": "", ...Object.fromEntries(written) });
  const { contentUrl } = await (await call("GET", `/artifacts/${id}`)).json<{ contentUrl: string }>();
  const serve = async (path: string) => (await app.fetch(new Request(contentUrl + path))).text();
  const tag = '<script src="/bridge.js"></script>';
  for (const [path, parts] of Object.entries(pages)) {
    expect(await serve(path)).toBe(parts.join(tag).replace("\uFEFF", ""));
  }
});
