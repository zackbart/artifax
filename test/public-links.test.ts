import { expect, test } from "vitest";
import { createApp } from "../src/server/app.ts";
import { agentFor, type Saved } from "../verify/agent.ts";
import { APP, options } from "./options.ts";

const { contentOrigin: CONTENT } = options;

const app = createApp({
  ...options,
  identify: async (request) =>
    request.headers.has("x-test-user") ? { ok: true, author: "alice@example.com" } : { ok: false, status: 401 },
});

const alice = agentFor({
  url: APP,
  fetch: (url, init) => app.agent(new Request(url, init as RequestInit<never>), "alice@example.com"),
});

const setPublic = async (id: string, isPublic: boolean) => {
  const response = await app.fetch(
    new Request(`${APP}/api/artifacts/${id}/public`, {
      method: "PUT",
      headers: { "content-type": "application/json", "x-test-user": "alice" },
      body: JSON.stringify({ isPublic }),
    }),
  );
  return (await response.json<{ publicLink: string | null }>()).publicLink;
};

const visit = (address: string, init?: RequestInit) =>
  app.fetch(new Request(address, { redirect: "manual", ...init } as RequestInit<never>));

const plan = () => alice.create("Plan", { "index.html": "<h1>Plan</h1>", "css/site.css": "h1{}" });

const linkIn = async (id: string) => (await alice.call<{ publicLink?: string }>("read_artifact", { id })).publicLink;

test("nobody outside can open anything until a person turns on its link", async () => {
  const { id } = await plan();
  expect(await linkIn(id)).toBeUndefined();
  for (const guess of [id, "null", "", "undefined"]) {
    expect((await visit(`${CONTENT}/p/${guess}/`)).status).toBe(404);
  }
  const attempt = new Request(`${APP}/api/artifacts/${id}/public`, { method: "PUT", body: '{"isPublic":true}' });
  expect((await app.fetch(attempt)).status).toBe(401);
  expect(await linkIn(id)).toBeUndefined();
});

test("a public link opens the page and its files, and only those", async () => {
  const [shared, secret] = [await plan(), await plan()];
  const link = (await setPublic(shared.id, true))!;
  expect(link).toMatch(/^https:\/\/pages-content\.example\.net\/p\/[a-z2-9]{16}\/$/);
  expect(link).not.toContain(shared.id);

  const page = await visit(link);
  const html = await page.text();
  expect(html).toContain("<h1>Plan</h1>");
  expect(html).not.toMatch(/bridge|alice/);
  expect(page.headers.get("content-security-policy")).toContain("sandbox allow-scripts");
  expect(page.headers.get("x-robots-tag")).toBe("noindex");
  expect(page.headers.get("cache-control")).toBe("private, no-cache, no-transform");
  expect(await (await visit(new URL("css/site.css", link).href)).text()).toBe("h1{}");

  const bare = await visit(link.slice(0, -1));
  expect([bare.status, bare.headers.get("location")]).toEqual([302, link]);
  expect((await visit(link.replace("/p/", `/${secret.id}/`))).status).toBe(403);
  expect((await visit(`${link}../${secret.id}/`)).status).toBe(404);
  for (const method of ["PUT", "POST", "DELETE"]) {
    expect((await visit(link, { method })).status).toBe(405);
  }
});

test("a public link stops when a person deletes what it shows, and can't delete it itself", async () => {
  const { id } = await plan();
  const link = (await setPublic(id, true))!;
  const remove = (address: string, headers = {}) => visit(address, { method: "DELETE", headers });
  expect((await remove(link)).status).toBe(405);
  expect((await remove(`${CONTENT}/api/artifacts/${id}`)).status).toBe(403);
  expect((await visit(link)).status).toBe(200);
  expect((await remove(`${APP}/api/artifacts/${id}`, { "x-test-user": "alice" })).status).toBe(200);
  expect((await visit(link)).status).toBe(404);
});

test("a slide taken out of a deck can't be opened by guessing its file", async () => {
  const deck = await alice.create("Deck", {
    "deck.json": '{"slides":["cover"]}',
    "slides/cover.html": "<h1>Hello</h1>",
    "slides/costs.html": "<h1>What it costs us</h1>",
    "assets/logo.svg": "<svg></svg>",
  });
  const link = (await setPublic(deck.id, true))!;
  const html = await (await visit(link)).text();
  expect(html).toContain("<h1>Hello</h1>");
  expect(html).not.toContain("costs");
  for (const path of ["slides/costs.html", "slides%2Fcosts.html", "deck.json", "slides/cover.html"]) {
    expect((await visit(link + path)).status).toBe(404);
  }
  expect((await visit(`${link}assets/logo.svg`)).status).toBe(200);
});

test("turning a link off stops it at once and for good", async () => {
  const { id } = await plan();
  const first = (await setPublic(id, true))!;
  expect(await setPublic(id, true)).toBe(first);
  const etag = (await visit(first)).headers.get("etag")!;
  expect((await visit(first, { headers: { "if-none-match": etag } })).status).toBe(304);
  expect(await setPublic(id, false)).toBeNull();
  for (const address of [first, new URL("css/site.css", first).href]) {
    const closed = await visit(address, { headers: { "if-none-match": etag } });
    expect(closed.status).toBe(404);
    expect(closed.headers.get("cache-control")).toBe("no-store");
  }
  const second = (await setPublic(id, true))!;
  expect(second).not.toBe(first);
  expect((await visit(first)).status).toBe(404);
  await alice.remove({ id } as Saved);
  expect((await visit(second)).status).toBe(404);
});

test("agents see that something is public but can't make it so, and a copy starts private", async () => {
  const { id } = await plan();
  const link = await setPublic(id, true);
  expect(await linkIn(id)).toBe(link);
  const copy = await alice.call<{ id: string; publicLink?: string }>("copy_artifact", { id, title: "Copy" });
  expect(copy.publicLink).toBeUndefined();
  expect(await linkIn(copy.id)).toBeUndefined();
  const { tools } = await (await alice.connected()).listTools();
  expect(JSON.stringify(tools.map(({ name, inputSchema }) => [name, inputSchema]))).not.toMatch(/public|share/i);
});
