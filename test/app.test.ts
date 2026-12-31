import { expect, test } from "vitest";
import { createApp } from "../src/server/app.ts";
import { agentFor } from "../verify/agent.ts";
import { APP, options } from "./options.ts";

const { contentOrigin: CONTENT } = options;

const asset = (path: string) =>
  new Response(path, {
    headers: {
      "cache-control": "public, max-age=0, must-revalidate",
      "content-type": path.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8",
    },
  });

const app = createApp({
  ...options,
  assets: { fetch: async (request: Request) => asset(new URL(request.url).pathname) } as unknown as Fetcher,
  identify: async (request) => {
    const author = request.headers.get("x-test-user");
    if (author === "keys-down@example.com") return { ok: false, status: 503 };
    return author === null ? { ok: false, status: 401 } : { ok: true, author };
  },
});

const as = (author: string) =>
  agentFor({ url: APP, fetch: (url, init) => app.agent(new Request(url, init as RequestInit<never>), author) });

const alice = as("alice@example.com");
const bob = as("bob@example.com");
const joe = as("agent:joe");

const get = (path: string, headers: Record<string, string> = {}) =>
  app.fetch(new Request(`${APP}/api${path}`, { headers: { "x-test-user": "alice@example.com", ...headers } }));

const create = () =>
  alice.create("Launch plan", {
    "index.html": '<link rel="stylesheet" href="css/site.css"><h1>Plan</h1>',
    "css/site.css": "body{}",
  });

const contentUrl = async (id: string) =>
  (await (await get(`/artifacts/${id}`)).json<{ contentUrl: string }>()).contentUrl;

const uploadLink = async () => (await alice.call<{ link: string }>("create_upload_link")).link;

const send = (link: string, bytes: Uint8Array, headers: Record<string, string> = {}) =>
  app.fetch(
    new Request(link, { method: "PUT", body: bytes, headers: { "content-length": String(bytes.length), ...headers } }),
  );

test("a page and its relative files open from the content domain, locked down", async () => {
  const { id } = await create();
  const url = await contentUrl(id);
  expect(new URL(url).origin).toBe(CONTENT);

  const html = await app.fetch(new Request(url));
  expect(await html.text()).toContain("<h1>Plan</h1>");
  expect(html.headers.get("content-type")).toBe("text/html; charset=utf-8");
  const policy = html.headers.get("content-security-policy");
  expect(policy).toContain(`frame-ancestors ${APP}`);
  expect(policy).toContain("sandbox allow-scripts");
  expect(policy).not.toContain("allow-same-origin");

  const css = await app.fetch(new Request(new URL("css/site.css", url)));
  expect(css.headers.get("content-type")).toBe("text/css; charset=utf-8");
  expect(await css.text()).toBe("body{}");

  const again = await app.fetch(new Request(url, { headers: { "if-none-match": html.headers.get("etag")! } }));
  expect(again.status).toBe(304);
});

test("nothing on the way may add to HTML artifax serves, and everything else can still be compressed", async () => {
  const cacheOf = async (address: string | URL, headers: Record<string, string> = {}) =>
    (await app.fetch(new Request(address, { headers }))).headers.get("cache-control");
  const page = await create();
  const doc = await alice.create("Notes", { "doc.md": "Hello" });
  const url = await contentUrl(page.id);
  const { etag } = Object.fromEntries((await app.fetch(new Request(url))).headers);
  for (const address of [url, await contentUrl(doc.id)]) {
    expect(await cacheOf(address)).toBe("private, no-cache, no-transform");
  }
  expect(await cacheOf(url, { "if-none-match": etag! })).toBe("private, no-cache, no-transform");
  expect(await cacheOf(new URL("css/site.css", url))).toBe("private, no-cache");
  for (const path of ["/", `/a/${page.id}`]) {
    expect(await cacheOf(`${APP}${path}`)).toBe("public, max-age=0, must-revalidate, no-transform");
  }
  expect(await cacheOf(`${APP}/assets/main.js`)).toBe("public, max-age=0, must-revalidate");
  expect(await cacheOf(`${CONTENT}/bridge.js`)).toBe("no-cache");
});

test("a link opens only what it was made for", async () => {
  const [first, second] = [await create(), await create()];
  const url = await contentUrl(first.id);
  const upload = await uploadLink();
  const tampered = [
    url.replace(first.id, second.id),
    url.replace(/\/\d+\./, `/${Date.now() + 1e12}.`),
    `${CONTENT}/${first.id}/index.html`,
    `${CONTENT}/`,
    upload.replace("/upload/", `/${first.id}/`),
    url.replace(first.id, "upload"),
  ];
  for (const address of tampered) expect((await app.fetch(new Request(address))).status).toBe(403);
  expect((await send(url.replace(first.id, "upload"), new Uint8Array(1))).status).toBe(403);
});

test("the content domain has no API and other hosts get nothing", async () => {
  expect((await app.fetch(new Request(`${CONTENT}/api/artifacts`))).status).toBe(403);
  expect((await app.fetch(new Request("https://artifax.example.workers.dev/api/artifacts"))).status).toBe(404);
});

test("the API needs sign-in, and a page can't call it", async () => {
  const { id } = await create();
  expect((await app.fetch(new Request(`${APP}/api/artifacts/${id}`))).status).toBe(401);
  expect((await get("/artifacts", { "x-test-user": "keys-down@example.com" })).status).toBe(503);
  for (const origin of ["null", CONTENT]) expect((await get(`/artifacts/${id}`, { origin })).status).toBe(403);
  expect((await get(`/artifacts/${id}`, { origin: APP })).status).toBe(200);
});

test("the public address can't create or act as an agent", async () => {
  const { id } = await create();
  const attempts = [
    ["POST", "/api/artifacts"],
    ["POST", "/agent/mcp"],
    ["POST", "/mcp"],
  ] as const;
  for (const [method, path] of attempts) {
    const response = await app.fetch(
      new Request(`${APP}${path}`, {
        method,
        headers: { "x-test-user": "alice@example.com", "authorization": "Bearer agent:joe" },
      }),
    );
    expect(await response.text()).not.toContain("jsonrpc");
  }
  expect((await get(`/artifacts/${id}`)).status).toBe(200);
});

test("an agent finds every action described, and only reading is marked safe", async () => {
  const client = await alice.connected();
  const { tools } = await client.listTools();
  const safe = tools.filter((tool) => tool.annotations?.readOnlyHint === true).map((tool) => tool.name);
  const destructive = tools.filter((tool) => tool.annotations?.destructiveHint !== false).map((tool) => tool.name);
  expect(client.getInstructions()).toContain("artifax keeps web pages");
  expect(tools.map((tool) => tool.name).toSorted()).toEqual([
    "add_research_files",
    "change_research",
    "copy_artifact",
    "create_artifact",
    "create_upload_link",
    "delete_artifact",
    "delete_research_files",
    "edit_artifact",
    "list_artifacts",
    "list_comments",
    "list_research_files",
    "look_at_artifact",
    "pin_artifact",
    "query_research",
    "read_artifact",
    "read_research_file",
    "reply_to_comment",
    "search_artifacts",
    "update_artifact",
  ]);
  expect(safe.toSorted()).toEqual([
    "list_artifacts",
    "list_comments",
    "list_research_files",
    "look_at_artifact",
    "query_research",
    "read_artifact",
    "read_research_file",
    "search_artifacts",
  ]);
  expect(destructive.filter((name) => !safe.includes(name)).toSorted()).toEqual([
    "add_research_files",
    "change_research",
    "delete_artifact",
    "delete_research_files",
    "edit_artifact",
    "update_artifact",
  ]);
  for (const tool of tools) expect(tool.description?.length).toBeGreaterThan(40);
});

test("an agent reads a page's files and the text it asks for", async () => {
  const { id, link } = await create();
  expect(link).toBe(`${APP}/a/${id}`);
  const plain = await bob.call("read_artifact", { id });
  expect(plain).toMatchObject({ save: 1, createdBy: "alice@example.com" });
  const files = [{ path: "css/site.css", size: 6, text: "body{}" }, { path: "index.html" }];
  expect(await bob.call("read_artifact", { id, paths: ["css/site.css"] })).toMatchObject({ files });
  expect(await bob.refusal("read_artifact", { id, paths: ["nope.css"] })).toBe("There is no nope.css in this artifact");
  expect(await bob.refusal("read_artifact", { id: "missing" })).toContain("There is no artifact missing");
  const { artifacts } = await bob.call<{ artifacts: Array<{ id: string }> }>("list_artifacts");
  expect(artifacts.map((artifact) => artifact.id)).toContain(id);
});

test("a file sent to an upload link can be saved into a page", async () => {
  const { id } = await create();
  const bytes = new Uint8Array([137, 80, 78, 71, 0, 255]);
  const { upload } = await (await send(await uploadLink(), bytes)).json<{ upload: string }>();
  const files = [{ path: "logo.png", upload }];
  expect(await alice.call("update_artifact", { id, basedOn: 1, files })).toMatchObject({
    save: 2,
    title: "Launch plan",
  });

  const image = await app.fetch(new Request(new URL("logo.png", await contentUrl(id))));
  expect(image.headers.get("content-type")).toBe("image/png");
  expect(new Uint8Array(await image.arrayBuffer())).toEqual(bytes);
  expect(await alice.refusal("read_artifact", { id, paths: ["logo.png"] })).toContain("isn't text");
  expect(await alice.refusal("update_artifact", { id, basedOn: 2, files })).toContain("Upload the file again");
});

test("an upload link takes only whole files of a reasonable size", async () => {
  const link = await uploadLink();
  expect((await app.fetch(new Request(link))).status).toBe(405);
  expect((await send(link, new Uint8Array(1), { "content-length": String(26 * 1024 * 1024) })).status).toBe(413);
  expect((await app.fetch(new Request(link, { method: "PUT" }))).status).toBe(411);
});

test("an agent with an old copy learns what changed instead of overwriting it", async () => {
  const { id } = await create();
  await bob.call("update_artifact", { id, basedOn: 1, files: [{ path: "css/site.css", text: "h1{}" }] });
  const refusal = await alice.refusal("update_artifact", { id, basedOn: 1, title: "Old" });
  expect(refusal).toContain("is on save 2");
  expect(refusal).toContain("css/site.css");
});

test("anyone on the team can change a page, and a named agent shows as itself", async () => {
  const { id } = await create();
  const saved = await joe.call("update_artifact", { id, basedOn: 1, title: "Better plan" });
  expect(saved).toMatchObject({ createdBy: "alice@example.com", updatedBy: "joe (agent)" });
});

test("a save says what will look broken", async () => {
  const page = await alice.create("Report", {
    "index.html": `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter&amp;display=swap">
      <script src="https://cdn.jsdelivr.net/npm/d3@7"></script><script src="https://evil.example.com/a.js"></script>
      <img src="logo.png"><img src="https://example.com/cat.png"><img src="data:image/png;base64,AA=="><img src="">
      <a href="/pricing.html">Pricing</a><a href="more/details.html#top">Details</a>
      <a href="https://example.com">Out</a><a href="#top">Top</a><a href="mailto:a@example.com">Mail</a>`,
    "more/details.html": '<a href="../index.html">Back</a><a href="./">Here</a><a href="q%26a.html">Q</a>',
    "more/q&a.html": "<h1>Q</h1>",
  });
  expect(page.problems).toEqual([
    "index.html loads https://evil.example.com/a.js, but pages can't load that from outside. Save it as a file in this artifact.",
    "index.html uses logo.png, which isn't saved in this artifact.",
    "index.html loads https://example.com/cat.png, but pages can't load that from outside. Save it as a file in this artifact.",
    "index.html uses /pricing.html, which points outside this artifact. Use a relative path such as css/site.css.",
    "more/details.html uses more/, which isn't saved in this artifact.",
  ]);
  const fixed = await alice.save(page, { "index.html": "<h1>Report</h1>", "more/details.html": "<p>Done</p>" });
  expect(fixed.problems).toEqual([]);

  const plan = await create();
  const removed = await alice.call("update_artifact", { id: plan.id, basedOn: 1, remove: ["css/site.css"] });
  expect(removed).toMatchObject({ problems: ["index.html uses css/site.css, which isn't saved in this artifact."] });
});

test("a deleted page stops opening", async () => {
  const page = await create();
  const url = await contentUrl(page.id);
  await alice.remove(page);
  expect((await get(`/artifacts/${page.id}`)).status).toBe(404);
  expect((await app.fetch(new Request(url))).status).toBe(404);
  expect(await alice.refusal("delete_artifact", { id: page.id })).toContain("may have been deleted");
});

test("only someone signed in can delete by hand, from artifax itself, and once is enough", async () => {
  const { id } = await create();
  const page = await contentUrl(id);
  const remove = (headers: Record<string, string>, url = `${APP}/api/artifacts/${id}`) =>
    app.fetch(new Request(url, { method: "DELETE", headers }));
  const bobs = { "x-test-user": "bob@example.com" };
  expect((await remove({})).status).toBe(401);
  for (const origin of ["null", CONTENT]) expect((await remove({ ...bobs, origin })).status).toBe(403);
  expect((await remove(bobs, page)).status).not.toBe(200);
  const throughHq = new Request(`https://artifax.internal/api/artifacts/${id}`, { method: "DELETE" });
  expect((await app.hq(throughHq, "bob@example.com")).status).toBe(404);
  const asHqRoute = new Request(`https://artifax.internal/hq/artifacts/${id}`, { method: "DELETE" });
  expect((await app.hq(asHqRoute, "bob@example.com")).status).toBe(404);
  expect((await get(`/artifacts/${id}`)).status).toBe(200);

  const deleted = await remove({ ...bobs, origin: APP });
  expect([deleted.status, await deleted.json()]).toEqual([200, { deleted: id }]);
  expect((await get(`/artifacts/${id}`)).status).toBe(404);
  expect((await app.fetch(new Request(page))).status).toBe(404);
  expect((await remove(bobs)).status).toBe(404);
  expect(await alice.refusal("read_artifact", { id })).toContain("may have been deleted");
});

test("no API response can act as a page, whatever it carries", async () => {
  const { id } = await create();
  const responses = await Promise.all([
    get("/artifacts"),
    get(`/artifacts/${id}`),
    get("/artifacts/missing"),
    get("/no-such-route"),
    app.fetch(new Request(`${APP}/api/artifacts`)),
  ]);
  for (const response of responses) {
    expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(response.headers.get("content-security-policy")).toContain("sandbox");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  }
});

test("an agent hears why it can't look, and what to do about it", async () => {
  const { id } = await create();
  expect(await bob.refusal("look_at_artifact", { id })).toContain("Try again in a minute");
  expect(await bob.refusal("look_at_artifact", { id, path: "css/site.css" })).toContain("Name an HTML file");
  expect(await bob.refusal("look_at_artifact", { id, path: "gone.html" })).toContain("There is no gone.html");
  expect(await bob.refusal("look_at_artifact", { id: "missing" })).toContain("There is no artifact missing");
});
