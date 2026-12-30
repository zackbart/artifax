import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { expect, test } from "vitest";
import { readOnly } from "../src/research/database.ts";
import { createApp } from "../src/server/app.ts";
import { agentFor } from "../verify/agent.ts";
import { APP, options } from "./options.ts";

const app = createApp(options);

const alice = agentFor({
  url: APP,
  fetch: (url, init) => app.agent(new Request(url, init as RequestInit<never>), "alice@example.com"),
});

const fetchFrom = (address: string, init?: RequestInit) => app.fetch(new Request(address, init as RequestInit<never>));

const api = <A>(path: string, init?: RequestInit) =>
  fetchFrom(`${APP}/api/artifacts/${path}`, init).then(async (response) => ({
    status: response.status,
    body: await response.json<A>(),
  }));

const PAGE = "<h1>Roofers</h1>";
const PUBLIC = JSON.stringify({
  queries: {
    "by-town": "SELECT name, town FROM roofers WHERE town = ?",
    "broken": "SELECT margin FROM secret_margins",
  },
  files: ["photos/", "report.txt"],
});

const start = async (files: Record<string, string> = {}) => {
  const { id } = await alice.create("Roofers", { "research.json": "{}", "index.html": PAGE, ...files });
  await alice.call("change_research", {
    id,
    statements: [
      { sql: "CREATE TABLE roofers (name TEXT, town TEXT, margin REAL)" },
      {
        sql: "INSERT INTO roofers VALUES (?, ?, ?), (?, ?, ?)",
        params: ["Ridge & Co", "Ashford", 0.4, "Slate Bros", "Dover", 0.2],
      },
    ],
  });
  await alice.call("add_research_files", {
    id,
    files: [
      { path: "photos/oak.txt", text: "oak" },
      { path: "photos-private/plan.txt", text: "plan" },
      { path: "report.txt", text: "report" },
      { path: "costs.txt", text: "costs" },
    ],
  });
  return id;
};

const contentUrl = async (id: string) => (await api<{ contentUrl: string }>(id)).body.contentUrl;

const makePublic = async (id: string) => {
  const { body } = await api<{ publicLink: string }>(`${id}/public`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: '{"isPublic":true}',
  });
  return body.publicLink;
};

const ask = async (root: string, query: string, params?: ReadonlyArray<unknown>) => {
  const response = await fetchFrom(`${root}_research/query`, {
    method: "POST",
    headers: { "content-type": "application/json", "origin": "null" },
    body: JSON.stringify({ query, params }),
  });
  const text = await response.text();
  return {
    status: response.status,
    text,
    rows: response.ok ? (JSON.parse(text) as { rows: unknown }).rows : undefined,
  };
};

const statusOf = async (address: string, init?: RequestInit) => (await fetchFrom(address, init)).status;

test("a sealed page may ask, and every answer lets it read what came back", async () => {
  const id = await start();
  const root = await contentUrl(id);
  const preflight = await fetchFrom(`${root}_research/query`, {
    method: "OPTIONS",
    headers: { "origin": "null", "access-control-request-method": "POST" },
  });
  expect(preflight.status).toBe(204);
  expect(preflight.headers.get("access-control-allow-origin")).toBe("*");
  expect(preflight.headers.get("access-control-allow-headers")).toBe("content-type");
  expect(preflight.headers.get("access-control-allow-methods")).toBe("GET, POST");
  expect(preflight.headers.has("access-control-allow-credentials")).toBe(false);

  expect(await ask(root, "SELECT name FROM roofers WHERE margin > ?", [0.3])).toMatchObject({
    status: 200,
    rows: [{ name: "Ridge & Co" }],
  });
  for (const path of ["query", "list", "files/report.txt", "files/gone.txt", "nothing"]) {
    const answer = await fetchFrom(`${root}_research/${path}`);
    expect(answer.headers.get("access-control-allow-origin")).toBe("*");
  }
});

test("a page can't change anything, whatever it sends", async () => {
  const id = await start();
  const root = await contentUrl(id);
  const attempts = [
    "DELETE FROM roofers",
    "WITH gone AS (SELECT 1) DELETE FROM roofers",
    "INSERT INTO roofers VALUES ('x', 'y', 1) RETURNING name",
    "SELECT 1; DELETE FROM roofers",
    "SELECT 1; PRAGMA case_sensitive_like = ON",
    "EXPLAIN DELETE FROM roofers",
    "PRAGMA user_version = 4",
    "DROP TABLE roofers",
    "/* SELECT */ DROP TABLE roofers",
  ];
  for (const sql of attempts) {
    expect({ sql, ...(await ask(root, sql)) }).toMatchObject({ sql, status: 400 });
  }
  for (const method of ["PUT", "DELETE", "PATCH", "POST"]) {
    expect(await statusOf(`${root}_research/files/report.txt`, { method })).toBe(405);
    expect(await statusOf(`${root}_research/list`, { method })).toBe(405);
  }
  expect(await statusOf(`${root}_research/query`, { method: "PUT", body: "{}" })).toBe(405);
  expect((await ask(root, "SELECT count(*) AS n FROM roofers")).rows).toEqual([{ n: 2 }]);
});

test("a page's link reaches one artifact's data and no other's", async () => {
  const [mine, other] = [await start(), await start()];
  const root = await contentUrl(mine);
  await alice.call("change_research", { id: other, statements: [{ sql: "CREATE TABLE only_there (a)" }] });
  expect((await ask(root, "SELECT * FROM only_there")).status).toBe(400);
  expect((await ask(root.replace(mine, other), "SELECT 1")).status).toBe(403);
  expect((await ask(root.replace(/\/\d+\./, "/9999999999999."), "SELECT 1")).status).toBe(403);
  const { link } = await alice.call<{ link: string }>("add_research_files", { id: mine });
  expect((await ask(`${link}/`, "SELECT 1")).status).toBe(405);
  const plain = await alice.create("Plain", { "index.html": PAGE });
  expect((await ask(await contentUrl(plain.id), "SELECT 1")).status).toBe(400);
  expect(await alice.refusal("query_research", { id: plain.id, sql: "SELECT 1" })).toContain("is a page");
});

test("people outside get named queries and listed files, and nothing that hints at more", async () => {
  const id = await start({ "public.json": PUBLIC });
  const [team, outside] = [await contentUrl(id), await makePublic(id)];
  for (const root of [team, outside]) {
    expect((await ask(root, "by-town", ["Ashford"])).rows).toEqual([{ name: "Ridge & Co", town: "Ashford" }]);
    expect(await (await fetchFrom(`${root}_research/files/photos/oak.txt`)).text()).toBe("oak");
    expect(await (await fetchFrom(`${root}_research/files/report.txt`)).text()).toBe("report");
  }
  for (const query of ["SELECT name FROM roofers", "SELECT 1", "roofers", "by-towns", "", "__proto__", "constructor"]) {
    expect(await ask(outside, query)).toMatchObject({
      status: 400,
      text: "There is no query by that name for this page.",
    });
  }
  for (const params of [[], ["a", "b"]]) {
    expect((await ask(outside, "by-town", params)).text).toBe("That query didn't work.");
  }
  expect((await ask(outside, "broken")).text).toBe("That query didn't work.");
  expect((await ask(team, "broken")).text).toContain("secret_margins");

  expect(await statusOf(`${outside}_research/list`)).toBe(403);
  for (const path of ["photos", "photos%2F..%2Fcosts.txt", "photos/nope.txt"]) {
    expect(await statusOf(`${outside}_research/files/${path}`)).toBe(404);
  }
  const hidden = ["costs.txt", "photos-private/plan.txt", "Report.txt", "nope.txt"];
  const answers = await Promise.all(hidden.map((path) => fetchFrom(`${outside}_research/files/${path}`)));
  expect(answers.map(({ status }) => status)).toEqual(hidden.map(() => 404));
  expect(new Set(await Promise.all(answers.map((answer) => answer.text()))).size).toBe(1);
  for (const path of ["public.json", "research.json", "public%2Ejson"]) {
    expect(await statusOf(outside + path)).toBe(404);
    expect(await statusOf(team + path)).toBe(200);
  }
});

test("a public folder needs its slash, and a public file is only that file", async () => {
  const id = await start({ "public.json": '{"files":["photos","report.txt"]}' });
  await alice.call("add_research_files", { id, files: [{ path: "report.txt/draft.txt", text: "draft" }] });
  const outside = await makePublic(id);
  const statuses = () =>
    Promise.all(
      ["report.txt", "report.txt/draft.txt", "photos/oak.txt"].map((path) =>
        statusOf(`${outside}_research/files/${path}`),
      ),
    );
  expect(await statuses()).toEqual([200, 404, 404]);
  const files = [{ path: "public.json", text: '{"files":["photos/","report.txt/"]}' }];
  await alice.call("update_artifact", { id, basedOn: 1, files });
  expect(await statuses()).toEqual([404, 200, 200]);
});

test("a query for people outside never gives them a rounded number", async () => {
  const queries = { big: "SELECT 100000000000000001 AS id", exact: "SELECT '100000000000000001' AS id" };
  const id = await start({ "public.json": JSON.stringify({ queries }) });
  const [team, outside] = [await contentUrl(id), await makePublic(id)];
  expect(await ask(outside, "big")).toMatchObject({ status: 400, text: "That query didn't work." });
  expect((await ask(team, "big")).text).toContain("CAST(id AS TEXT)");
  expect((await ask(outside, "exact")).rows).toEqual([{ id: "100000000000000001" }]);
});

test("a page hears that a number is infinite, instead of getting nothing", async () => {
  const id = await start();
  const answer = await ask(await contentUrl(id), "SELECT 1e308 * 1e308 AS product");
  expect(answer).toMatchObject({ status: 400, text: expect.stringContaining("CAST(product AS TEXT)") });
});

test("without public.json, or with a broken one, people outside get the page and no data", async () => {
  for (const files of [{}, { "public.json": '{"queries":{"by town":"SELECT 1"},"files":["report.txt"]}' }]) {
    const outside = await makePublic(await start(files));
    expect(await (await fetchFrom(outside)).text()).toContain(PAGE);
    expect((await ask(outside, "SELECT 1")).status).toBe(400);
    expect(await statusOf(`${outside}_research/files/report.txt`)).toBe(404);
  }
});

test("a change to public.json counts right away, and off means off at once", async () => {
  const id = await start({ "public.json": PUBLIC });
  const outside = await makePublic(id);
  expect((await ask(outside, "by-town", ["Dover"])).status).toBe(200);
  await alice.call("update_artifact", { id, basedOn: 1, files: [{ path: "public.json", text: "{}" }] });
  expect((await ask(outside, "by-town", ["Dover"])).status).toBe(400);
  await alice.call("update_artifact", { id, basedOn: 2, files: [{ path: "public.json", text: PUBLIC }] });
  expect((await ask(outside, "by-town", ["Dover"])).status).toBe(200);
  await api(`${id}/public`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: '{"isPublic":false}',
  });
  expect((await ask(outside, "by-town", ["Dover"])).status).toBe(404);
  expect(await statusOf(`${outside}_research/files/report.txt`)).toBe(404);
});

test("the database itself undoes whatever a read does", async () => {
  const id = await start();
  const left = await runInDurableObject(env.RESEARCH.getByName(id), (_, { storage }) => {
    const seen = readOnly(storage, () => {
      storage.sql.exec("DELETE FROM roofers");
      storage.sql.exec("CREATE TABLE sneaky (a)");
      return storage.sql.exec("SELECT count(*) AS n FROM roofers").one()["n"];
    });
    const tables = storage.sql.exec("SELECT name FROM sqlite_schema WHERE name = 'sneaky'").toArray();
    return [seen, storage.sql.exec("SELECT count(*) AS n FROM roofers").one()["n"], tables.length];
  });
  expect(left).toEqual([0, 2, 0]);
});
