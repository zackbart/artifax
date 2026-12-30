import { env } from "cloudflare:workers";
import { expect, test } from "vitest";
import { createApp } from "../src/server/app.ts";

const APP = "https://pages.example.com";
const CONTENT = "https://pages-content.example.net";

const app = createApp({
  db: env.DB,
  files: env.FILES,
  assets: { fetch: async () => new Response("<!doctype html>") } as unknown as Fetcher,
  appOrigin: APP,
  contentOrigin: CONTENT,
  linkKey: "test-key-test-key-test-key-test-key",
  identify: async (request) => {
    const email = request.headers.get("x-test-user");
    return email === null ? null : { email };
  },
});

const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  app.fetch(
    new Request(`${APP}/api${path}`, {
      method,
      headers: { "x-test-user": "alice@example.com", "content-type": "application/json", ...headers },
      ...(body === undefined ? {} : { body: body instanceof Uint8Array ? body : JSON.stringify(body) }),
    }),
  );

const create = async () => {
  const response = await call("POST", "/artifacts", {
    title: "Launch plan",
    files: [
      { path: "index.html", text: '<link rel="stylesheet" href="css/site.css"><h1>Plan</h1>' },
      { path: "css/site.css", text: "body{}" },
    ],
  });
  expect(response.status).toBe(200);
  return response.json<{ id: string; save: number }>();
};

const contentUrl = async (id: string) =>
  (await (await call("GET", `/artifacts/${id}`)).json<{ contentUrl: string }>()).contentUrl;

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

test("a link opens only the page it was made for", async () => {
  const [first, second] = [await create(), await create()];
  const url = await contentUrl(first.id);
  const tampered = [
    url.replace(first.id, second.id),
    url.replace(/\/\d+\./, `/${Date.now() + 1e12}.`),
    `${CONTENT}/${first.id}/index.html`,
    `${CONTENT}/`,
  ];
  for (const address of tampered) expect((await app.fetch(new Request(address))).status).toBe(403);
});

test("the content domain has no API and other hosts get nothing", async () => {
  expect((await app.fetch(new Request(`${CONTENT}/api/artifacts`))).status).toBe(403);
  expect((await app.fetch(new Request("https://artifax.example.workers.dev/api/artifacts"))).status).toBe(404);
});

test("every API route needs sign-in, and a page can't call it", async () => {
  const { id } = await create();
  const signedOut = await app.fetch(new Request(`${APP}/api/artifacts/${id}`));
  expect(signedOut.status).toBe(401);
  for (const origin of ["null", CONTENT]) {
    expect((await call("DELETE", `/artifacts/${id}`, undefined, { origin })).status).toBe(403);
  }
  expect((await call("GET", `/artifacts/${id}`, undefined, { origin: APP })).status).toBe(200);
});

test("an upload can be saved into a page, and an old copy is refused with the changed files", async () => {
  const { id } = await create();
  const bytes = new Uint8Array([137, 80, 78, 71, 0, 255]);
  const { upload } = await (
    await call("POST", "/uploads", bytes, { "content-type": "application/octet-stream" })
  ).json<{ upload: string }>();
  const saved = await call("POST", `/artifacts/${id}/saves`, { basedOn: 1, files: [{ path: "logo.png", upload }] });
  expect(await saved.json()).toMatchObject({ save: 2, title: "Launch plan" });

  const image = await app.fetch(new Request(new URL("logo.png", await contentUrl(id))));
  expect(image.headers.get("content-type")).toBe("image/png");
  expect(new Uint8Array(await image.arrayBuffer())).toEqual(bytes);

  const stale = await call("POST", `/artifacts/${id}/saves`, { basedOn: 1, title: "Old" });
  expect(stale.status).toBe(409);
  expect(await stale.json()).toMatchObject({ current: 2, changed: [{ path: "logo.png", removed: false }] });
});

test("anyone on the team can change a page, and it stays its creator's", async () => {
  const { id } = await create();
  const body = { basedOn: 1, title: "Better plan" };
  const saved = await call("POST", `/artifacts/${id}/saves`, body, { "x-test-user": "bob@example.com" });
  expect(await saved.json()).toMatchObject({ createdBy: "alice@example.com", updatedBy: "bob@example.com" });
});

test("a deleted page stops opening", async () => {
  const { id } = await create();
  const url = await contentUrl(id);
  expect((await call("DELETE", `/artifacts/${id}`)).status).toBe(204);
  expect((await call("GET", `/artifacts/${id}`)).status).toBe(404);
  expect((await app.fetch(new Request(url))).status).toBe(404);
});

test("no API response can act as a page, whatever it carries", async () => {
  const { id } = await create();
  const responses = await Promise.all([
    call("GET", "/artifacts"),
    call("GET", `/artifacts/${id}`),
    call("GET", "/artifacts/missing"),
    call("GET", "/no-such-route"),
    app.fetch(new Request(`${APP}/api/artifacts`)),
  ]);
  for (const response of responses) {
    expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(response.headers.get("content-security-policy")).toContain("sandbox");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  }
});
