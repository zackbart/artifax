import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { expect, test } from "vitest";
import { createApp } from "../src/server/app.ts";
import { agentFor } from "../verify/agent.ts";
import { APP, options } from "./options.ts";

const LAST_BEFORE_SEARCH = "0005_taken_uploads.sql";
const MOST_PER_SEARCH = 40;
const MADE = 55;

test("artifacts made before search existed keep everything and are found without anyone saving them", async () => {
  const db = env.BEFORE_SEARCH;
  const last = env.MIGRATIONS.findIndex(({ name }) => name === LAST_BEFORE_SEARCH);
  await applyD1Migrations(db, env.MIGRATIONS.slice(0, last + 1));
  const made = Array.from({ length: MADE }, (_, at) => ({ id: `old${at}`, key: `old-key-${at}` }));
  await Promise.all(made.map(({ key }) => env.FILES.put(key, "The walnut desk")));
  await db.batch(
    made.flatMap(({ id, key }, at) => [
      db
        .prepare("INSERT INTO artifacts VALUES (?, ?, 7, 'token', 1, 'alice@example.com', ?, 'bob@example.com', ?, ?)")
        .bind(id, `Desk ${at}`, at, at === 0 ? "public" : null, "doc.md"),
      db.prepare("INSERT INTO blobs VALUES (?, 15, NULL, 1)").bind(key),
      db.prepare("INSERT INTO files VALUES (?, 'doc.md', ?, 1)").bind(id, key),
    ]),
  );
  const before = await db.prepare("SELECT * FROM artifacts ORDER BY id").all();

  await applyD1Migrations(db, env.MIGRATIONS);
  const after = await db.prepare("SELECT * FROM artifacts ORDER BY id").all();
  expect(after.results).toEqual(before.results.map((row) => ({ ...row, pinned_at: null, brand_id: null })));

  const app = createApp({ ...options, db });
  const joe = agentFor({
    url: APP,
    fetch: (url, init) => app.agent(new Request(url, init as RequestInit<never>), "agent:joe"),
  });
  const search = (words: string) =>
    joe.call<{ artifacts: ReadonlyArray<unknown>; note?: string }>("search_artifacts", { words, limit: 100 });

  const first = await search("desk");
  expect(first.artifacts).toHaveLength(MADE);
  expect(first.note).toContain("Search again");
  const second = await search("walnut");
  expect(second.artifacts).toHaveLength(MADE);
  expect(second).not.toHaveProperty("note");
  expect(MADE).toBeGreaterThan(MOST_PER_SEARCH);
});

test("the hourly clean-up reads old artifacts too", async () => {
  await env.DB.prepare("UPDATE indexed_artifacts SET save = 0").run();
  const app = createApp(options);
  const joe = agentFor({
    url: APP,
    fetch: (url, init) => app.agent(new Request(url, init as RequestInit<never>), "agent:joe"),
  });
  await joe.create("Shelf", { "doc.md": "Pine.\n" });
  await app.catchUpSearch();
  const left = await env.DB.prepare(
    "SELECT count(*) AS n FROM artifacts LEFT JOIN indexed_artifacts ON artifact_id = id WHERE indexed_artifacts.save IS NOT artifacts.save",
  ).first("n");
  expect(left).toBe(0);
});
