import { env } from "cloudflare:workers";
import { expect, test } from "vitest";
import { createApp } from "../src/server/app.ts";
import type { Databases } from "../src/research/sweep.ts";
import { agentFor } from "../verify/agent.ts";
import { APP, options } from "./options.ts";

const appWith = (research: Databases, files: Partial<R2Bucket> = {}) => {
  const { FILES } = env;
  const bucket = { put: FILES.put.bind(FILES), get: FILES.get.bind(FILES), delete: FILES.delete.bind(FILES), ...files };
  const app = createApp({ ...options, research, files: bucket as R2Bucket });
  const alice = agentFor({
    url: APP,
    fetch: (url, init) => app.agent(new Request(url, init as RequestInit<never>), "alice@example.com"),
  });
  return { app, alice };
};

const { app, alice } = appWith(env.RESEARCH);

interface Rows {
  readonly columns: ReadonlyArray<string>;
  readonly rows: ReadonlyArray<Record<string, unknown>>;
  readonly stoppedEarly?: boolean;
}

const MB = 1024 * 1024;

const start = async (files: Record<string, string> = {}) =>
  (await alice.create("Garden survey", { "research.json": "{}", ...files })).id;

const change = (id: string, ...statements: ReadonlyArray<string | { sql: string; params: ReadonlyArray<unknown> }>) =>
  alice.call<{ rowsChanged: number }>("change_research", {
    id,
    statements: statements.map((statement) => (typeof statement === "string" ? { sql: statement } : statement)),
  });

const query = (id: string, sql: string, params?: ReadonlyArray<unknown>) =>
  alice.call<Rows>("query_research", { id, sql, ...(params !== undefined && { params }) });

const refusedQuery = (id: string, sql: string, params?: ReadonlyArray<unknown>) =>
  alice.refusal("query_research", { id, sql, ...(params !== undefined && { params }) });

const linkFor = async (id: string) => (await alice.call<{ link: string }>("add_research_files", { id })).link;

const send = (address: string, body: Uint8Array | ReadableStream, headers: Record<string, string> = {}) =>
  app.fetch(new Request(address, { method: "PUT", body, headers }));

const upload = async (id: string, path: string, body: Uint8Array | string, headers: Record<string, string> = {}) => {
  const bytes = typeof body === "string" ? new TextEncoder().encode(body) : body;
  return send(`${await linkFor(id)}/${path}`, bytes, { "content-length": String(bytes.length), ...headers });
};

const api = (path: string, init?: RequestInit) =>
  app.fetch(new Request(`${APP}/api/artifacts/${path}`, init as RequestInit<never>));

const open = async (id: string, path: string, headers: Record<string, string> = {}, method = "GET") => {
  const { contentUrl } = await (await api(id)).json<{ contentUrl: string }>();
  return app.fetch(new Request(`${contentUrl}_research/files/${path}`, { method, headers }));
};

const list = (id: string, wanted: Record<string, string> = {}) =>
  alice.call<{
    folders: ReadonlyArray<{ path: string; files: number }>;
    files: ReadonlyArray<{ path: string; size: number; type: string }>;
    next?: string;
  }>("list_research_files", { id, ...wanted });

const storedKeys = async () => (await env.FILES.list()).objects.map(({ key }) => key);

const sweepLater = async (swept = app) => {
  await env.DB.prepare("UPDATE blobs SET expires_at = expires_at - 86400000 WHERE expires_at IS NOT NULL").run();
  await swept.sweep();
};

test("an agent makes tables, loads rows and reads them back as they were", async () => {
  const id = await start();
  const rows = [
    { name: "Fern", height: 40, note: "Likes shade" },
    { name: "Moss", height: 2.5, note: null },
  ];
  const { rowsChanged } = await change(
    id,
    "CREATE TABLE plants (name TEXT PRIMARY KEY, height, note)",
    {
      sql: "INSERT INTO plants SELECT value ->> 'name', value ->> 'height', value ->> 'note' FROM json_each(?)",
      params: [JSON.stringify(rows)],
    },
    { sql: "INSERT INTO plants VALUES (?, ?, ?)", params: ["Oak; or 'ash' ?", 2000, null] },
  );
  expect(rowsChanged).toBe(3);
  expect(await query(id, "SELECT *, typeof(height) AS kind FROM plants WHERE height > ? ORDER BY name", [2])).toEqual({
    columns: ["name", "height", "note", "kind"],
    rows: [
      { ...rows[0], kind: "integer" },
      { ...rows[1], kind: "real" },
      { name: "Oak; or 'ash' ?", height: 2000, note: null, kind: "integer" },
    ],
  });
  expect(await alice.call("read_artifact", { id })).toMatchObject({
    kind: "research",
    save: 1,
    research: {
      files: 0,
      tables: [
        {
          name: "plants",
          rows: 3,
          columns: [
            { name: "name", type: "TEXT" },
            { name: "height", type: "" },
            { name: "note", type: "" },
          ],
        },
      ],
    },
  });
});

test("a change counts whole or not at all, and says why it didn't", async () => {
  const id = await start();
  await change(id, "CREATE TABLE plants (name TEXT PRIMARY KEY)", "INSERT INTO plants VALUES ('Fern')");
  const failing = [
    ["INSERT INTO plants VALUES ('Moss')", "INSERT INTO plants VALUES ('Fern')"],
    ["DROP TABLE plants", "INSERT INTO nowhere VALUES (1)"],
    ["DELETE FROM plants", "SELECT 1"],
  ];
  const said = [];
  for (const sql of failing) {
    said.push(await alice.refusal("change_research", { id, statements: sql.map((each) => ({ sql: each })) }));
  }
  expect(said[0]).toContain("UNIQUE constraint failed: plants.name");
  expect(said[1]).toContain("no such table: nowhere");
  expect(said[2]).toContain("Reading is for queries");
  expect((await query(id, "SELECT name FROM plants")).rows).toEqual([{ name: "Fern" }]);
});

test("a trigger, a view and a quoted name all work, and mistakes are explained", async () => {
  const id = await start();
  await change(
    id,
    `CREATE TABLE "odd ""name;" (a INTEGER)`,
    "CREATE TABLE log (said TEXT)",
    `CREATE TRIGGER noted AFTER INSERT ON "odd ""name;" BEGIN INSERT INTO log VALUES ('added; ' || new.a); END;`,
    `INSERT INTO "odd ""name;" VALUES (1) -- and; done?`,
    "CREATE VIEW latest AS SELECT said FROM log",
  );
  expect((await query(id, "SELECT said FROM latest; ")).rows).toEqual([{ said: "added; 1" }]);
  const { research } = await alice.call<{ research: { tables: ReadonlyArray<{ name: string; rows: number }> } }>(
    "read_artifact",
    { id },
  );
  expect(research.tables.map(({ name, rows }) => [name, rows])).toEqual([
    ["latest", 1],
    ["log", 1],
    [`odd "name;`, 1],
  ]);
  expect(await refusedQuery(id, "SELECT ?", [])).toContain("has 1 ? marks, but params has 0 values");
  expect(await refusedQuery(id, "SELECT :a", ["x"])).toContain("Mark each value with a plain ?");
  expect(await refusedQuery(id, "SELECT 1 AS a, 2 AS a")).toContain("Two columns are called a");
  expect(await refusedQuery(id, "SELECT nope FROM log")).toContain("no such column: nope");
  expect(await refusedQuery(id, "SELECT 'open")).toContain("never closes");
});

test("a view that lost its table never hides the other tables", async () => {
  const id = await start();
  await change(
    id,
    "CREATE TABLE plants (name TEXT)",
    "INSERT INTO plants VALUES ('Fern')",
    "CREATE TABLE old (name TEXT)",
    "CREATE VIEW latest AS SELECT name FROM old",
    "DROP TABLE old",
  );
  const { research } = await alice.call<{ research: { tables: ReadonlyArray<{ name: string; problem?: string }> } }>(
    "read_artifact",
    { id },
  );
  expect(research.tables).toEqual([
    { name: "latest", rows: 0, columns: [], problem: expect.stringContaining("no such table: main.old") },
    { name: "plants", rows: 1, columns: [{ name: "name", type: "TEXT" }] },
  ]);
  expect((await api(`${id}/research`)).status).toBe(200);
});

test("a whole number too large to give exactly is refused, never rounded", async () => {
  const id = await start();
  const [one, other] = ["100000000000000000", "100000000000000001"];
  await change(
    id,
    "CREATE TABLE posts (id INTEGER PRIMARY KEY, said TEXT, score REAL)",
    `INSERT INTO posts VALUES (${one}, 'one', 1e300), (${other}, 'other', 2.5), (-9223372036854775808, 'least', 1e19)`,
    "INSERT INTO posts VALUES (9007199254740991, 'safe', 1), (9007199254740992, 'first unsafe', 1)",
    "INSERT INTO posts VALUES (9223372036854775807, 'most', 1)",
  );
  for (const said of ["one", "other", "least", "first unsafe", "most"]) {
    const refused = await refusedQuery(id, "SELECT said, id FROM posts WHERE said = ?", [said]);
    expect([said, refused]).toEqual([said, expect.stringContaining("CAST(id AS TEXT)")]);
  }
  expect((await query(id, "SELECT id, score FROM posts WHERE said = 'safe'")).rows).toEqual([
    { id: Number.MAX_SAFE_INTEGER, score: 1 },
  ]);
  expect((await query(id, "SELECT score FROM posts ORDER BY score DESC LIMIT 2")).rows).toEqual([
    { score: 1e300 },
    { score: 1e19 },
  ]);
  const sql = "SELECT CAST(id AS TEXT) AS id FROM posts WHERE id = ?";
  expect((await query(id, sql, [other])).rows).toEqual([{ id: other }]);

  const rounded = Number(one);
  expect(await refusedQuery(id, sql, [rounded])).toContain("Send it as text");
  const statements = [
    { sql: "DELETE FROM posts WHERE said = 'safe'" },
    { sql: "DELETE FROM posts WHERE id = ?", params: [rounded] },
  ];
  expect(await alice.refusal("change_research", { id, statements })).toContain("Send it as text");
  expect(await change(id, { sql: "DELETE FROM posts WHERE id = ?", params: [other] })).toEqual({ rowsChanged: 1 });
  expect((await query(id, "SELECT said FROM posts ORDER BY id")).rows.map(({ said }) => said)).toEqual([
    "least",
    "safe",
    "first unsafe",
    "one",
    "most",
  ]);
});

test("people see a whole number of any size exactly", async () => {
  const id = await start();
  const numbers = ["-9223372036854775808", "-9007199254740991", "7", "100000000000000001", "9223372036854775807"];
  await change(
    id,
    `CREATE TABLE seen ("the ""id""" INTEGER, "c0" TEXT, real REAL)`,
    ...numbers.map((number) => `INSERT INTO seen VALUES (${number}, 'x', 1e17)`),
  );
  const page = await (await api(`${id}/research/page?table=seen&from=0`)).json();
  const rows = [numbers[0], -9007199254740991, 7, numbers[3], numbers[4]].map((number) => [number, "x", 1e17]);
  expect(page).toMatchObject({ columns: ['the "id"', "c0", "real"], rows, hasMore: false });
  for (const [at, row] of rows.entries()) {
    expect(await rowAt(id, "seen", at)).toEqual(row);
  }
});

test("infinity is never passed off as empty", async () => {
  const id = await start();
  await change(id, "CREATE TABLE sums (product REAL)", "INSERT INTO sums VALUES (1e308 * 10), (-9e999), (NULL)");
  expect(await refusedQuery(id, "SELECT product FROM sums")).toContain("CAST(product AS TEXT)");
  const { rows } = await (await api(`${id}/research/page?table=sums&from=0`)).json<{ rows: unknown }>();
  expect(rows).toEqual([["Inf"], ["-Inf"], [null]]);
});

test("a table's columns include the generated ones", async () => {
  const id = await start();
  await change(
    id,
    "CREATE TABLE ledger (k INTEGER, doubled INTEGER GENERATED ALWAYS AS (k * 2) STORED, tripled AS (k * 3))",
    "CREATE VIRTUAL TABLE words USING fts5(body)",
  );
  const { research } = await alice.call<{ research: { tables: ReadonlyArray<{ columns: unknown }> } }>(
    "read_artifact",
    { id },
  );
  expect(research.tables.map(({ columns }) => columns)).toEqual([
    [
      { name: "k", type: "INTEGER" },
      { name: "doubled", type: "INTEGER" },
      { name: "tripled", type: "" },
    ],
    [{ name: "body", type: "" }],
  ]);
});

test("a query stops at 1,000 rows or 1 MB, and says so", async () => {
  const id = await start();
  const upTo = (most: number, value = "n") =>
    `WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM c WHERE n < ${most}) SELECT ${value} AS v FROM c`;
  const whole = await query(id, upTo(1000));
  expect([whole.rows.length, whole.stoppedEarly]).toEqual([1000, undefined]);
  const many = await query(id, upTo(1001));
  expect([many.rows.length, many.stoppedEarly]).toEqual([1000, true]);
  const long = await query(id, upTo(500, "printf('%.*c', 5000, 'x')"));
  expect(long.stoppedEarly).toBe(true);
  expect(long.rows.length).toBeGreaterThan(190);
  expect(long.rows.length).toBeLessThan(201);
});

test("rows can come from a stored file, so an agent needn't write them out", async () => {
  const id = await start();
  const rows = Array.from({ length: 5000 }, (_, index) => ({ name: `Plant ${index}`, height: index }));
  await upload(id, "imports/plants.json", JSON.stringify(rows));
  await change(id, "CREATE TABLE plants (name TEXT, height INTEGER)");
  const load = (file: string) => ({
    sql: "INSERT INTO plants SELECT value ->> 'name', value ->> 'height' FROM json_each(?)",
    params: [{ file }],
  });
  expect(await change(id, load("imports/plants.json"))).toEqual({ rowsChanged: 5000 });
  await upload(id, "big.json", new Uint8Array(2_000_001));
  await upload(id, "picture", new Uint8Array([137, 80, 78, 71, 255]));
  for (const [file, why] of [
    ["gone.json", "There is no gone.json"],
    ["big.json", "Split it into smaller files"],
    ["picture", "isn't text"],
  ] as const) {
    const said = await alice.refusal("change_research", { id, statements: [load(file)] });
    expect(said).toContain("Nothing was changed");
    expect(said).toContain(why);
  }
});

test("one change takes all its files as they were at one moment, or nothing", async () => {
  const id = await start();
  const paths = Array.from({ length: 5 }, (_, at) => `parts/${at}.txt`);
  const store = (text: string) =>
    alice.call("add_research_files", { id, files: paths.map((path) => ({ path, text })) });
  await store("old");
  await change(id, "CREATE TABLE parts (said TEXT)");
  const load = { id, statements: paths.map((file) => ({ sql: "INSERT INTO parts VALUES (?)", params: [{ file }] })) };
  let opened = 0;
  const reading = (onSecond: (key: string) => Promise<R2ObjectBody | null>) => {
    opened = 0;
    return appWith(env.RESEARCH, {
      get: (async (key: string) => {
        opened += 1;
        return opened === 2 ? onSecond(key) : env.FILES.get(key);
      }) as unknown as R2Bucket["get"],
    }).alice;
  };
  const replacing = reading(async (key) => {
    await store("new");
    return env.FILES.get(key);
  });
  await replacing.call("change_research", load);
  const kept = async () => (await query(id, "SELECT said, count(*) AS n FROM parts GROUP BY said")).rows;
  expect(await kept()).toEqual([{ said: "old", n: 5 }]);
  const said = await reading(async () => null).refusal("change_research", load);
  expect(said).toContain("Nothing was changed. parts/1.txt was replaced or deleted");
  expect(await kept()).toEqual([{ said: "old", n: 5 }]);
});

test("files go straight in at their paths, keep their type and never touch the page", async () => {
  const id = await start({ "index.html": "<h1>Garden</h1>" });
  const sent = await upload(id, "sources/www.example.com/visit~8685594c925d", "<p>Hi", { "content-type": "text/html" });
  expect(await sent.json()).toEqual({ path: "sources/www.example.com/visit~8685594c925d", size: 5, type: "text/html" });
  const link = await linkFor(id);
  for (const path of ["photos/oak%20street.png", "photos/elm.png", "raw"]) {
    expect((await send(`${link}/${path}`, new Uint8Array(3), { "content-length": "3" })).status).toBe(200);
  }
  const { added } = await alice.call<{ added: unknown }>("add_research_files", {
    id,
    files: [
      { path: "notes.md", text: "# Notes" },
      { path: "visit", text: "<p>", type: "text/html" },
    ],
  });
  expect(added).toEqual([
    { path: "notes.md", size: 7, type: "text/markdown; charset=utf-8" },
    { path: "visit", size: 3, type: "text/html" },
  ]);
  expect(await list(id)).toEqual({
    folders: [
      { path: "photos/", files: 2 },
      { path: "sources/", files: 1 },
    ],
    files: [
      { path: "notes.md", size: 7, type: "text/markdown; charset=utf-8" },
      { path: "raw", size: 3, type: "application/octet-stream" },
      { path: "visit", size: 3, type: "text/html" },
    ],
  });
  expect(await alice.call("read_artifact", { id })).toMatchObject({
    save: 1,
    files: [{ path: "index.html" }, { path: "research.json" }],
    research: { files: 6 },
  });
});

test("files written in one call all land or none do", async () => {
  const id = await start();
  const files = [
    { path: "a.txt", text: "new" },
    { path: "b.txt", text: "new" },
  ];
  await alice.call("add_research_files", { id, files: [{ path: "a.txt", text: "old" }] });
  await sweepLater();
  const before = await storedKeys();
  let puts = 0;
  const { alice: unlucky } = appWith(env.RESEARCH, {
    put: (async (key: string, body: Uint8Array) => {
      puts += 1;
      if (puts === 2) {
        await new Promise((resolve) => setTimeout(resolve, 200));
        throw new Error("Storage is down");
      }
      return env.FILES.put(key, body);
    }) as R2Bucket["put"],
  });
  expect(await unlucky.refusal("add_research_files", { id, files })).toContain("internal server error");
  expect(await (await open(id, "a.txt")).text()).toBe("old");
  expect((await list(id)).files.map(({ path }) => path)).toEqual(["a.txt"]);
  await sweepLater();
  expect(await storedKeys()).toEqual(before);

  const twice = [...files, { path: "a.txt", text: "newer" }];
  expect(await alice.refusal("add_research_files", { id, files: twice })).toContain("a.txt is in files twice");
  expect(await storedKeys()).toEqual(before);
  await alice.call("add_research_files", { id, files });
  expect(await (await open(id, "a.txt")).text()).toBe("new");
  expect(await (await open(id, "b.txt")).text()).toBe("new");
});

test("an upload link takes files for one research only, and nothing else", async () => {
  const [id, other] = [await start(), await start()];
  const link = await linkFor(id);
  const one = { "content-length": "1" };
  expect((await send(`${link.replace(id, other)}/a.txt`, new Uint8Array(1), one)).status).toBe(403);
  expect((await app.fetch(new Request(`${link}/a.txt`))).status).toBe(405);
  expect((await send(`${link}/a.txt`, new Uint8Array(1), { "content-length": String(90 * MB + 1) })).status).toBe(413);
  expect((await app.fetch(new Request(`${link}/a.txt`, { method: "PUT" }))).status).toBe(411);
  for (const path of ["", "../a.txt", "a%2F..%2Fb.txt", "a//b.txt", "_research/a.txt", "50%25.txt"]) {
    expect((await send(`${link}/${path}`, new Uint8Array(1), one)).status).toBeGreaterThanOrEqual(400);
  }
  const { contentUrl } = await (await api(id)).json<{ contentUrl: string }>();
  expect((await send(`${contentUrl}_research/files/a.txt`, new Uint8Array(1), one)).status).toBe(405);
  expect(await list(id)).toEqual({ folders: [], files: [] });
});

test("a folder with many files comes in pages, and search looks inside every folder", async () => {
  const id = await start();
  const files = Array.from({ length: 130 }, (_, index) => ({
    path: `a/n${String(index).padStart(3, "0")}.txt`,
    text: "",
  }));
  await alice.call("add_research_files", { id, files });
  await alice.call("add_research_files", {
    id,
    files: ["a/deep/Oak.txt", "ab/oak.txt", "a%", "oak"]
      .filter((path) => path !== "a%")
      .map((path) => ({ path, text: "x" })),
  });
  const first = await list(id, { folder: "a" });
  expect([first.folders, first.files.length]).toEqual([[{ path: "a/deep/", files: 1 }], 99]);
  const rest = await list(id, { folder: "a/", after: first.next! });
  expect([rest.files.length, rest.next]).toEqual([31, undefined]);
  expect(new Set([...first.files, ...rest.files].map(({ path }) => path)).size).toBe(130);
  const found = async (wanted: Record<string, string>) => (await list(id, wanted)).files.map(({ path }) => path);
  expect(await found({ search: "OAK" })).toEqual(["a/deep/Oak.txt", "ab/oak.txt", "oak"]);
  expect(await found({ search: "oak", folder: "a" })).toEqual(["a/deep/Oak.txt"]);
  expect(await found({ search: "%" })).toEqual([]);
});

test("folders come before files, and no page skips or repeats one", async () => {
  const id = await start();
  const add = (paths: ReadonlyArray<string>) =>
    alice.call("add_research_files", { id, files: paths.map((path) => ({ path, text: "x" })) });
  const numbered = (count: number, name: (at: string) => string) =>
    Array.from({ length: count }, (_, at) => name(String(at).padStart(3, "0")));
  await add(numbered(120, (at) => `photos/a${at}.png`));
  await add(numbered(70, (at) => `photos/house ${at}/front.png`));
  await add(numbered(50, (at) => `photos/z${at}/front.png`));
  await add(["photos/interior", "photos/interior/oven.png"]);
  const seen: Array<ReadonlyArray<string>> = [];
  let after: string | undefined;
  do {
    const page = await list(id, { folder: "photos", ...(after !== undefined && { after }) });
    seen.push([...page.folders, ...page.files].map(({ path }) => path));
    after = page.next;
  } while (after !== undefined);
  expect(seen.map(({ length }) => length)).toEqual([100, 100, 42]);
  const all = seen.flat();
  expect(new Set(all).size).toBe(242);
  expect(all.findIndex((path) => !path.endsWith("/"))).toBe(121);
  expect(all).toContain("photos/interior");
  expect(all).toContain("photos/interior/");
});

test("a folder that isn't a relative path is refused, the way adding a file there is", async () => {
  const id = await start();
  await upload(id, "photos/a.png", "x");
  for (const folder of ["photos", "photos/"]) expect((await list(id, { folder })).files).toHaveLength(1);
  for (const folder of ["", "/"]) expect((await list(id, { folder })).folders).toHaveLength(1);
  const added = await alice.refusal("add_research_files", { id, files: [{ path: "/photos/b.png", text: "x" }] });
  expect(added).toContain("Use a relative path");
  for (const folder of ["/photos/", "../photos", "photos//"]) {
    expect(await alice.refusal("list_research_files", { id, folder })).toContain("Use a relative path");
  }
  const { contentUrl } = await (await api(id)).json<{ contentUrl: string }>();
  expect((await app.fetch(new Request(`${contentUrl}_research/list?folder=/photos/`))).status).toBe(400);
});

test("agents hear what research can't do before or when they try it", async () => {
  const id = await start();
  await upload(id, "notes/method.md", "Rang them.");
  const { tools } = await (await alice.connected()).listTools();
  const about = (name: string) => tools.find((tool) => tool.name === name)?.description;
  expect(about("copy_artifact")).toContain("Research can't be copied yet");
  expect(about("create_artifact")).toContain("research.json, with or without its page");
  const edits = [{ find: "Rang", replace: "Called" }];
  const stored = await alice.refusal("edit_artifact", { id, path: "notes/method.md", edits });
  expect(stored).toContain("add_research_files");
  const missing = await alice.refusal("edit_artifact", { id, path: "notes/nope.md", edits });
  expect(missing).toContain("There is no notes/nope.md");
  expect(missing).not.toContain("add_research_files");
});

test("a long text file reads in parts that join up, and anything else gets a link", async () => {
  const id = await start();
  const text = "é🌿a".repeat(20_000);
  await upload(id, "long.txt", text);
  let read = "";
  let from: string | undefined;
  let parts = 0;
  while (parts === 0 || from !== undefined) {
    const part: { text: string; next?: string } = await alice.call("read_research_file", {
      id,
      path: "long.txt",
      ...(from !== undefined && { from }),
    });
    read += part.text;
    from = part.next;
    parts += 1;
  }
  expect([read === text, parts]).toEqual([true, 2]);
  const bytes = new Uint8Array([137, 80, 78, 71, 0, 255]);
  await upload(id, "photos/a b.png", bytes);
  const picture = await alice.call<{ text?: string; link: string }>("read_research_file", {
    id,
    path: "photos/a b.png",
  });
  expect(picture).toMatchObject({ size: 6, type: "image/png" });
  expect(picture.text).toBeUndefined();
  const whole = await app.fetch(new Request(picture.link));
  expect(whole.headers.get("content-disposition")).toBe("attachment; filename*=UTF-8''a%20b.png");
  expect(await whole.bytes()).toEqual(bytes);
  await upload(id, "empty.txt", "");
  expect(await alice.call("read_research_file", { id, path: "empty.txt" })).toMatchObject({ text: "", size: 0 });
  expect(await alice.refusal("read_research_file", { id, path: "gone" })).toContain("There is no gone");
});

test("the parts of a long file are always of one version, down to the last character", async () => {
  const id = await start();
  const long = `\uFEFF${"x".repeat(99_997)}`;
  await upload(id, "long.txt", `${long}\uFEFFend`);
  const read = (from?: unknown) =>
    alice.call<{ text: string; next?: unknown }>("read_research_file", { id, path: "long.txt", from });
  const first = await read();
  const rest = await read(first.next);
  expect(first.text + rest.text === `${long.slice(1)}\uFEFFend`).toBe(true);
  expect(rest.next).toBeUndefined();
  await upload(id, "long.txt", "y".repeat(100_003));
  const refusal = (from: unknown) => alice.refusal("read_research_file", { id, path: "long.txt", from });
  expect(await refusal(first.next)).toContain("Read it again without from");
  expect(await refusal("100000")).toContain("Read it again without from");
});

test("stored files can't run script, and only safe ones open in place", async () => {
  const id = await start();
  const cases = [
    ["photo.png", undefined, "inline", "image/png"],
    ["paper.pdf", undefined, "inline", "application/pdf"],
    ["notes.txt", undefined, "inline", "text/plain; charset=utf-8"],
    ["sound", "audio/mpeg", "inline", "audio/mpeg"],
    ["film.mp4", undefined, "inline", "video/mp4"],
    ["page.html", undefined, "attachment", "text/html; charset=utf-8"],
    ["no-ending", "text/html", "attachment", "text/html"],
    ["also", "application/xhtml+xml", "attachment", "application/xhtml+xml"],
    ["sent-by-fetch.html", "text/plain;charset=UTF-8", "attachment", "text/html; charset=utf-8"],
    ["words", "text/plain;charset=UTF-8", "inline", "text/plain;charset=utf-8"],
    ["logo.svg", undefined, "attachment", "image/svg+xml"],
    ["code.js", undefined, "attachment", "text/plain; charset=utf-8"],
    ["sly", "text/ecmascript", "attachment", "text/plain; charset=utf-8"],
    ["zip", undefined, "attachment", "application/octet-stream"],
  ] as const;
  for (const [path, type, disposition, served] of cases) {
    await upload(id, path, "x", type === undefined ? {} : { "content-type": type });
    const { headers } = await open(id, path);
    expect([path, headers.get("content-disposition")?.split(";")[0], headers.get("content-type")]).toEqual([
      path,
      disposition,
      served,
    ]);
    expect(headers.get("x-content-type-options")).toBe("nosniff");
    expect(headers.get("cache-control")).toBe(
      served.startsWith("text/html") ? "private, no-cache, no-transform" : "private, no-cache",
    );
    const policy = headers.get("content-security-policy");
    expect(policy).toMatch(path === "paper.pdf" ? /^script-src 'none'$/ : /^default-src 'none';.*; sandbox$/);
  }
  const asText = await open(id, "page.html?text");
  expect([asText.headers.get("content-type"), asText.headers.get("content-disposition")]).toEqual([
    "text/plain; charset=utf-8",
    "inline; filename*=UTF-8''page.html",
  ]);
  expect((await open(id, "zip?text")).headers.get("content-disposition")).toContain("attachment");
  expect((await open(id, "photo.png?download")).headers.get("content-disposition")).toContain("attachment");
});

test("a recording can be played from the middle", async () => {
  const id = await start();
  await upload(id, "talk.mp3", "0123456789");
  const cases = [
    ["bytes=2-4", 206, "234", "bytes 2-4/10"],
    ["bytes=7-", 206, "789", "bytes 7-9/10"],
    ["bytes=-2", 206, "89", "bytes 8-9/10"],
    ["bytes=0-99", 206, "0123456789", "bytes 0-9/10"],
    ["bytes=5-2", 200, "0123456789", null],
    ["lines=1-2", 200, "0123456789", null],
  ] as const;
  for (const [range, status, body, where] of cases) {
    const part = await open(id, "talk.mp3", { range });
    expect([range, part.status, await part.text(), part.headers.get("content-range")]).toEqual([
      range,
      status,
      body,
      where,
    ]);
    expect(part.headers.get("content-length")).toBe(String(body.length));
  }
  for (const range of ["bytes=10-", "bytes=99-120", "bytes=-0"]) {
    const outside = await open(id, "talk.mp3", { range });
    expect([outside.status, outside.headers.get("content-range")]).toEqual([416, "bytes */10"]);
    expect(await outside.text()).toBe("The file is only 10 bytes long.");
  }
  const etag = (await open(id, "talk.mp3")).headers.get("etag")!;
  const same = await open(id, "talk.mp3", { "if-none-match": etag, "range": "bytes=99-" });
  expect([same.status, await same.text()]).toEqual([304, ""]);
});

test("a download that picks up where it stopped never joins two versions", async () => {
  const id = await start();
  const path = "talk.mp3";
  await upload(id, path, "aaaaaaaaaa");
  const pickUp = async (version: string, range = "bytes=7-") => {
    const rest = await open(id, path, { range, "if-range": version });
    return [rest.status, await rest.text(), rest.headers.get("content-range"), rest.headers.get("content-length")];
  };
  const versionNow = async () => (await open(id, path)).headers.get("etag")!;
  const first = await versionNow();
  expect(await versionNow()).toBe(first);
  expect(await pickUp(first)).toEqual([206, "aaa", "bytes 7-9/10", "3"]);

  await upload(id, path, "bbbbbbbbbb");
  const whole = [200, "bbbbbbbbbb", null, "10"];
  expect(await pickUp(first)).toEqual(whole);
  expect(await pickUp(first, "bytes=99-")).toEqual(whole);
  expect(await pickUp("Wed, 01 Apr 2026 10:00:00 GMT")).toEqual(whole);

  const second = await versionNow();
  await upload(id, path, "bbbbbbbbbb", { "content-type": "audio/ogg" });
  expect(await versionNow()).not.toBe(second);
});

test("the link an agent downloads with only ever gives the version it was made for", async () => {
  const id = await start();
  const path = "calls/june notes.txt";
  const at = encodeURI(path);
  await upload(id, at, "aaaaaaaaaa");
  await upload(id, "other.txt", "other");
  const linkNow = async () => (await alice.call<{ link: string }>("read_research_file", { id, path })).link;
  const get = async (link: string, headers: Record<string, string> = {}, method = "GET") => {
    const got = await app.fetch(new Request(link, { method, headers }));
    return [got.status, await got.text()];
  };
  const refusal = "This file was replaced or deleted after this link was made. Read it again to get a new link.";
  const first = await linkNow();
  expect(await get(first)).toEqual([200, "aaaaaaaaaa"]);
  expect(await get(first, { range: "bytes=7-" })).toEqual([206, "aaa"]);
  expect(await get(first.replace(at, "other.txt"))).toEqual([410, refusal]);
  const { headers } = await app.fetch(new Request(first, { method: "HEAD" }));

  await upload(id, at, "aaaaaaaaaa");
  const asked = [{}, { range: "bytes=7-" }, { range: "bytes=99-" }, { "if-none-match": headers.get("etag")! }];
  for (const each of asked) expect(await get(first, each)).toEqual([410, refusal]);
  expect((await get(first, {}, "HEAD"))[0]).toBe(410);
  expect(await (await open(id, at)).text()).toBe("aaaaaaaaaa");

  const second = await linkNow();
  expect(await get(second)).toEqual([200, "aaaaaaaaaa"]);
  await alice.call("delete_research_files", { id, paths: [path] });
  expect(await get(second, { range: "bytes=7-" })).toEqual([410, refusal]);
  expect((await open(id, at)).status).toBe(404);
});

test("asking only about a file describes all of it", async () => {
  const id = await start();
  await upload(id, "talk.mp3", "0123456789");
  const whole = await open(id, "talk.mp3");
  const about = ["etag", "content-length", "content-type", "accept-ranges", "content-range"];
  const described = ({ status, headers }: Response) => [status, ...about.map((name) => headers.get(name))];
  for (const headers of [{}, { range: "bytes=2-4" }, { range: "bytes=99-" }]) {
    const only = await open(id, "talk.mp3", headers, "HEAD");
    expect(described(only)).toEqual(described(whole));
    expect(await only.text()).toBe("");
  }
  await whole.text();
  expect((await open(id, "nope.mp3", {}, "HEAD")).status).toBe(404);
});

test("replaced and deleted files are cleaned up, and nothing else is", async () => {
  const id = await start();
  const before = await storedKeys();
  for (const text of ["one", "two"]) await upload(id, "a.txt", text);
  for (const path of ["b/1.txt", "b/2.txt", "bb.txt"]) await upload(id, path, path);
  await sweepLater();
  expect((await storedKeys()).filter((key) => !before.includes(key))).toHaveLength(4);
  expect(await (await open(id, "a.txt")).text()).toBe("two");
  expect(await alice.call("delete_research_files", { id, paths: ["b/", "nope", "a.txt"] })).toEqual({
    deleted: 3,
    missing: ["nope"],
  });
  await sweepLater();
  expect((await storedKeys()).filter((key) => !before.includes(key))).toHaveLength(1);
  expect(await (await open(id, "bb.txt")).text()).toBe("bb.txt");
});

test("a path deletes that exact file, and only a slash at the end deletes a folder", async () => {
  const id = await start();
  const add = (...paths: ReadonlyArray<string>) =>
    alice.call("add_research_files", { id, files: paths.map((path) => ({ path, text: path })) });
  const remove = (...paths: ReadonlyArray<string>) => alice.call("delete_research_files", { id, paths });
  const left = async () => (await list(id, { search: "source" })).files.map(({ path }) => path);
  await add("source", "source/a.txt", "source/b/c.txt", "sources/d.txt");
  expect(await remove("source")).toEqual({ deleted: 1, missing: [] });
  expect(await left()).toEqual(["source/a.txt", "source/b/c.txt", "sources/d.txt"]);
  expect(await remove("source", "nope", "nope/", "/")).toEqual({
    deleted: 0,
    missing: ["source", "nope", "nope/", "/"],
    problems: [expect.stringContaining("send source/")],
  });
  await add("source");
  expect(await remove("source/")).toEqual({ deleted: 2, missing: [] });
  expect(await left()).toEqual(["source", "sources/d.txt"]);
});

test("an upload that outlived its place leaves nothing behind, whenever the clean-up runs", async () => {
  const id = await start();
  const link = await linkFor(id);
  await sweepLater();
  const before = await storedKeys();
  const slowly = async (path: string, to = app) => {
    const { readable, writable } = new FixedLengthStream(4);
    const headers = { "content-length": "4" };
    const sent = to.fetch(new Request(`${link}/${path}`, { method: "PUT", body: readable, headers }));
    const writer = writable.getWriter();
    await writer.write(new Uint8Array(2));
    await expect.poll(uploading).toBe(1);
    return async () => {
      await writer.write(new Uint8Array(2));
      await writer.close();
      return (await sent).status;
    };
  };

  const finish = await slowly("late.txt");
  await sweepLater();
  expect(await finish()).toBe(400);
  await sweepLater();
  expect(await storedKeys()).toEqual(before);

  const finishMidSweep = await slowly("later.txt");
  const said: Array<number> = [];
  const files = {
    delete: async (keys: string | Array<string>) => {
      await env.FILES.delete(keys);
      said.push(await finishMidSweep());
    },
  };
  await sweepLater(appWith(env.RESEARCH, files).app);
  expect(said).toEqual([400]);
  await sweepLater();
  expect(await storedKeys()).toEqual(before);

  const { app: unlucky } = appWith(env.RESEARCH, {
    put: (async (key: string, body: ReadableStream) => {
      await env.FILES.put(key, body);
      throw new Error("The answer got lost");
    }) as R2Bucket["put"],
  });
  const finishUnheard = await slowly("latest.txt", unlucky);
  await sweepLater();
  expect(await finishUnheard()).toBe(500);
  await sweepLater();
  expect(await storedKeys()).toEqual(before);
  expect(await uploading()).toBe(0);
});

test("files that took too long to arrive are refused as late, not as missing research", async () => {
  const id = await start();
  const files = ["a.txt", "b.txt"].map((path) => ({ path, text: "new" }));
  await alice.call("add_research_files", { id, files: [{ path: "a.txt", text: "old" }] });
  const { alice: slow } = appWith(env.RESEARCH, {
    put: (async (key: string, body: Uint8Array) => {
      await sweepLater();
      return env.FILES.put(key, body);
    }) as R2Bucket["put"],
  });
  const said = await slow.refusal("add_research_files", { id, files });
  expect(said).toContain("Nothing was stored");
  expect(said).toContain("Send them again");
  expect((await list(id)).files.map(({ path }) => path)).toEqual(["a.txt"]);
  expect((await alice.call<{ added: ReadonlyArray<unknown> }>("add_research_files", { id, files })).added).toHaveLength(
    2,
  );
});

const uploading = () =>
  env.DB.prepare("SELECT count(*) AS n FROM blobs WHERE expires_at IS NOT NULL").first<number>("n");

test.each([
  { who: "an agent", remove: (id: string) => alice.call("delete_artifact", { id }) },
  { who: "a person", remove: (id: string) => api(id, { method: "DELETE" }) },
])("research $who deletes loses its database and files, and a late write can't bring them back", async ({ remove }) => {
  const before = await storedKeys();
  const id = await start();
  await change(id, "CREATE TABLE plants (name TEXT)");
  await upload(id, "a.txt", "a");
  const link = await linkFor(id);
  const { readable, writable } = new FixedLengthStream(4);
  const late = send(`${link}/late.txt`, readable, { "content-length": "4" });
  const writer = writable.getWriter();
  await writer.write(new Uint8Array(2));
  await remove(id);
  await writer.write(new Uint8Array(2));
  await writer.close();
  expect((await late).status).toBe(404);

  const database = env.RESEARCH.getByName(id);
  expect(await database.change([{ sql: "CREATE TABLE plants (name TEXT)", params: [] }])).toEqual({
    ok: false,
    message: "This research was deleted.",
  });
  expect(await database.query({ sql: "SELECT 1", params: [] })).toMatchObject({ ok: false });
  expect(await alice.refusal("query_research", { id, sql: "SELECT 1" })).toContain("There is no artifact");
  expect((await upload2(link)).status).toBe(404);
  await sweepLater();
  expect((await storedKeys()).filter((key) => !before.includes(key))).toEqual([]);
  expect(await waiting()).toBe(0);
});

const upload2 = (link: string) => send(`${link}/b.txt`, new Uint8Array(1), { "content-length": "1" });

const waiting = () => env.DB.prepare("SELECT count(*) AS n FROM databases_to_erase").first<number>("n");

test("a database that couldn't be erased the first time is erased by the clean-up", async () => {
  const id = await start();
  await change(id, "CREATE TABLE plants (name TEXT)");
  const down = appWith({
    getByName: () => ({ erase: () => Promise.reject(new Error("Down")) }),
  } as unknown as Databases);
  await down.alice.call("delete_artifact", { id });
  await down.app.sweep();
  expect(await waiting()).toBe(1);
  expect(await env.RESEARCH.getByName(id).tables()).toMatchObject({ ok: true, value: [{ name: "plants" }] });
  await app.sweep();
  expect(await waiting()).toBe(0);
  expect(await env.RESEARCH.getByName(id).tables()).toMatchObject({ ok: false });
});

test("new rows and files count as a change, by whoever made it", async () => {
  const id = await start();
  const bob = agentFor({
    url: APP,
    fetch: (url, init) => app.agent(new Request(url, init as RequestInit<never>), "bob@example.com"),
  });
  const LONG_AGO = 1_000;
  const changedBy = async (act: () => Promise<unknown>) => {
    await env.DB.prepare("UPDATE artifacts SET updated_at = ?, updated_by = 'alice@example.com' WHERE id = ?")
      .bind(LONG_AGO, id)
      .run();
    await act();
    const { updatedAt, updatedBy, save } = await (
      await api(id)
    ).json<{ updatedAt: number; updatedBy: string; save: number }>();
    expect(save).toBe(1);
    return updatedAt === LONG_AGO ? "nobody" : updatedBy;
  };
  const asBob = (name: string, input: Record<string, unknown>) => () => bob.call(name, { id, ...input });
  const link = await linkFor(id);

  expect(await changedBy(asBob("change_research", { statements: [{ sql: "CREATE TABLE plants (name)" }] }))).toBe(
    "bob@example.com",
  );
  expect(await changedBy(asBob("add_research_files", { files: [{ path: "a.txt", text: "a" }] }))).toBe(
    "bob@example.com",
  );
  expect(await changedBy(asBob("delete_research_files", { paths: ["a.txt"] }))).toBe("bob@example.com");
  expect(await changedBy(() => send(`${link}/b.txt`, new TextEncoder().encode("b"), { "content-length": "1" }))).toBe(
    "alice@example.com",
  );

  expect(await changedBy(asBob("delete_research_files", { paths: ["a.txt"] }))).toBe("nobody");
  expect(await changedBy(asBob("query_research", { sql: "SELECT * FROM plants" }))).toBe("nobody");
  expect(
    await changedBy(() =>
      bob.refusal("change_research", { id, statements: [{ sql: "INSERT INTO trees VALUES (1)" }] }),
    ),
  ).toBe("nobody");
});

test("rows that landed are never reported as failed because the date couldn't be saved", async () => {
  const id = await start();
  await env.DB.prepare(
    "CREATE TRIGGER no_dates BEFORE UPDATE OF updated_at ON artifacts BEGIN SELECT raise(ABORT, 'no'); END",
  ).run();
  try {
    expect(await change(id, "CREATE TABLE plants (name)", "INSERT INTO plants VALUES ('Fern')")).toEqual({
      rowsChanged: 1,
    });
  } finally {
    await env.DB.prepare("DROP TRIGGER no_dates").run();
  }
  expect((await query(id, "SELECT name FROM plants")).rows).toEqual([{ name: "Fern" }]);
});

test("an answer that never came is never reported as saved or lost", async () => {
  const id = await start();
  const { alice: unlucky } = appWith({
    getByName: () => ({ change: () => Promise.reject(new Error("Reset")) }),
  } as unknown as Databases);
  const said = await unlucky.refusal("change_research", { id, statements: [{ sql: "CREATE TABLE a (b)" }] });
  expect(said).toContain("may or may not have been saved");
});

test("research can hold a page that comes and goes, but never turns into something else", async () => {
  const id = await start();
  expect(await alice.refusal("look_at_artifact", { id })).toContain("has no page yet");
  const save = (basedOn: number, args: Record<string, unknown>) => ({ id, basedOn, ...args });
  await alice.call("update_artifact", save(1, { files: [{ path: "index.html", text: "<h1>Hi</h1>" }] }));
  await alice.call("update_artifact", save(2, { remove: ["index.html"] }));
  expect(await alice.refusal("update_artifact", save(3, { remove: ["research.json"] }))).toContain("can't be removed");
  for (const path of ["deck.json", "doc.md"]) {
    expect(await alice.refusal("update_artifact", save(3, { files: [{ path, text: "" }] }))).toContain(
      "stays research",
    );
  }
  const files = [
    { path: "research.json", text: "{}" },
    { path: "deck.json", text: "{}" },
  ];
  expect(await alice.refusal("create_artifact", { title: "Both", files })).toContain("exactly one main file");
  const page = await alice.create("Page", { "index.html": "<h1>Hi</h1>" });
  expect(await alice.refusal("update_artifact", { id: page.id, basedOn: 1, remove: ["index.html"] })).toContain(
    "can't be removed",
  );
  expect(
    await alice.refusal("update_artifact", { id: page.id, basedOn: 1, files: [{ path: "research.json", text: "{}" }] }),
  ).toContain("stays page");
});

test("research can't be copied, and the app and the tool both say why", async () => {
  const id = await start({ "index.html": "<h1>Garden</h1>" });
  expect(await alice.refusal("copy_artifact", { id, title: "Copy" })).toContain("can't be copied yet, because");
  const refused = await api(`${id}/copy`, { method: "POST" });
  expect([refused.status, await refused.text()]).toEqual([
    400,
    expect.stringContaining("can't be copied yet, because"),
  ]);
});

test("research needs its own page before it can be public, and a person sees what they'd share", async () => {
  const id = await start();
  const turnOn = () =>
    api(`${id}/public`, { method: "PUT", headers: { "content-type": "application/json" }, body: '{"isPublic":true}' });
  const refused = await turnOn();
  expect([refused.status, await refused.text()]).toEqual([400, expect.stringContaining("needs its own page")]);
  await change(id, "CREATE TABLE plants (name TEXT, height INTEGER, cost REAL)");
  await alice.call("add_research_files", {
    id,
    files: [
      { path: "photos/a", text: "" },
      { path: "photos/b/c", text: "" },
    ],
  });
  const saved = await alice.call<{ problems: ReadonlyArray<string> }>("update_artifact", {
    id,
    basedOn: 1,
    files: [
      { path: "index.html", text: '<img src="_research/files/photos/a"><img src="gone.png">' },
      {
        path: "public.json",
        text: JSON.stringify({
          queries: {
            tall: "SELECT name, height AS 'how tall?' FROM plants WHERE height > ?",
            wrong: "SELECT nope FROM plants",
            writes: "DELETE FROM plants",
          },
          files: ["photos/", "plan.pdf", "photos", "photos/b", "photos/a"],
        }),
      },
    ],
  });
  expect(saved.problems).toEqual([
    "index.html uses gone.png, which isn't saved in this artifact.",
    "public.json: wrong doesn't work. The database said: no such column: nope at offset 7",
    expect.stringContaining("public.json: writes doesn't work. A query can only read"),
    expect.stringContaining("photos is a folder, so naming it without a slash shares nothing"),
    expect.stringContaining("write photos/b/"),
  ]);
  expect(await (await api(`${id}/research/sharing`)).json()).toMatchObject({
    hasPage: true,
    queries: [{ name: "tall", columns: ["name", "how tall?"] }],
    files: [
      { path: "photos/", files: 2 },
      { path: "plan.pdf", files: 0 },
      { path: "photos/a", files: 1 },
    ],
  });
  expect((await turnOn()).status).toBe(200);
  const broken = await alice.call<{ problems: ReadonlyArray<string> }>("update_artifact", {
    id,
    basedOn: 2,
    files: [{ path: "public.json", text: '{"queries":{"by town":"SELECT 1"}}' }],
  });
  expect(broken.problems.join()).toContain(`"by town" can't name a query`);
});

test("people look through rows a page at a time and read a long value in full", async () => {
  const id = await start();
  await change(
    id,
    "CREATE TABLE notes (n INTEGER, body TEXT, raw BLOB)",
    `WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM c WHERE n < 60)
     INSERT INTO notes SELECT n, printf('%.*c', 5000, 'x'), x'00ff' FROM c`,
  );
  interface Page {
    readonly rows: ReadonlyArray<ReadonlyArray<unknown>>;
    readonly hasMore: boolean;
  }
  const page = async (from: number) => (await api(`${id}/research/page?table=notes&from=${from}`)).json<Page>();
  const [first, second] = [await page(0), await page(50)];
  expect([first.rows.length, first.hasMore, second.rows.length, second.hasMore]).toEqual([50, true, 10, false]);
  expect(first.rows[0]).toEqual([1, `${"x".repeat(200)}…`, "(2 bytes)"]);
  expect(await rowAt(id, "notes", 59)).toEqual([60, "x".repeat(5000), "AP8="]);
  for (const table of ["nope", "notes; DROP TABLE notes", 'notes" WHERE 0 --']) {
    expect((await api(`${id}/research/page?table=${encodeURIComponent(table)}&from=0`)).status).toBe(400);
  }
});

interface Shown {
  readonly rows: ReadonlyArray<ReadonlyArray<unknown>>;
  readonly prints: ReadonlyArray<string>;
}

const shownAt = async (id: string, table: string, from = 0) =>
  (await api(`${id}/research/page?table=${table}&from=${from}`)).json<Shown>();

const wholeRow = async (id: string, table: string, at: number, print = "") =>
  (await api(`${id}/research/row?${new URLSearchParams({ table, at: String(at), print })}`)).json();

const rowAt = async (id: string, table: string, at: number) =>
  wholeRow(id, table, at, (await shownAt(id, table, at)).prints[0]);

test("opening a row gives the one that was on screen, or nothing", async () => {
  const id = await start();
  const long = "x".repeat(300);
  await change(
    id,
    "CREATE TABLE fruit (id INTEGER PRIMARY KEY, name TEXT)",
    `INSERT INTO fruit VALUES (1, 'Apple'), (2, 'Pear'), (3, '${long}one')`,
    "CREATE VIEW mixed AS SELECT name FROM fruit ORDER BY random()",
  );
  const { prints } = await shownAt(id, "fruit");
  expect(await wholeRow(id, "fruit", 1, prints[1])).toEqual([2, "Pear"]);
  await change(id, `UPDATE fruit SET name = '${long}two' WHERE id = 3`);
  expect(await wholeRow(id, "fruit", 2, prints[2])).toBeNull();
  await change(id, "DELETE FROM fruit WHERE id = 1", "INSERT INTO fruit VALUES (4, 'Lime')");
  expect(await wholeRow(id, "fruit", 1, prints[1])).toBeNull();
  expect(await wholeRow(id, "fruit", 9, prints[1])).toBeNull();
  await change(id, "ALTER TABLE fruit RENAME COLUMN name TO kind", "DROP VIEW mixed");
  await change(id, "CREATE VIEW mixed AS SELECT kind FROM fruit ORDER BY random()");
  expect(await wholeRow(id, "fruit", 0, prints[1])).toBeNull();

  const seen = await shownAt(id, "mixed");
  const at = seen.rows.findIndex(([name]) => name === "Lime");
  const answers = await Promise.all(Array.from({ length: 20 }, () => wholeRow(id, "mixed", at, seen.prints[at])));
  expect(new Set(answers.map((row) => JSON.stringify(row)))).toEqual(new Set(['["Lime"]', "null"]));
});

test("search finds research by its page and title, never by its rows", async () => {
  const id = await start({ "index.html": "<h1>Zinnia beds</h1>" });
  await change(id, "CREATE TABLE quagga (word TEXT)", "INSERT INTO quagga VALUES ('xylophone')");
  await alice.call("add_research_files", { id, files: [{ path: "vuvuzela.txt", text: "kazoo" }] });
  const found = async (words: string) =>
    (await alice.call<{ artifacts: ReadonlyArray<{ id: string }> }>("search_artifacts", { words })).artifacts.map(
      (artifact) => artifact.id,
    );
  expect(await found("zinnia")).toEqual([id]);
  for (const words of ["xylophone", "quagga", "vuvuzela", "kazoo"]) expect(await found(words)).toEqual([]);
});
