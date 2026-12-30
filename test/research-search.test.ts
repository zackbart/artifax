import { expect, test } from "vitest";
import { createApp } from "../src/server/app.ts";
import { agentFor } from "../verify/agent.ts";
import { APP, options } from "./options.ts";

const app = createApp(options);

const alice = agentFor({
  url: APP,
  fetch: (url, init) => app.agent(new Request(url, init as RequestInit<never>), "alice@example.com"),
});

const BOOKS = 30;
const PASSAGES = 30_000;
const EACH_TIME = 3000;
const FAST_ENOUGH_MS = 1000;

const WORDS =
  "river stone lantern harbor quiet garden letter winter copper bridge morning paper orchard signal window ladder market velvet candle thunder".split(
    " ",
  );

const passage = (index: number) => {
  const words = Array.from({ length: 60 }, (_, at) => WORDS[(index * 7 + at * at * 3 + at) % WORDS.length]);
  if (index % 5000 === 17) words.splice(30, 0, "the beekeepers were gathering honey");
  if (index === 20_017) words.push("beekeeping beekeeping");
  return { book: `Book ${(index % BOOKS) + 1}`, body: words.join(" ") };
};

test("an agent keeps 30 books and searches 30,000 passages with the ordinary tools", async () => {
  const { id } = await alice.create("Book shelf", { "research.json": "{}" });
  const change = (sql: string, ...params: ReadonlyArray<unknown>) =>
    alice.call<{ rowsChanged: number }>("change_research", { id, statements: [{ sql, params }] });
  await change("CREATE VIRTUAL TABLE passages USING fts5(book UNINDEXED, body, tokenize = 'porter unicode61')");
  for (let from = 0; from < PASSAGES; from += EACH_TIME) {
    const rows = JSON.stringify(Array.from({ length: EACH_TIME }, (_, index) => passage(from + index)));
    await change("INSERT INTO passages SELECT value ->> 'book', value ->> 'body' FROM json_each(?)", rows);
  }
  const search = (words: string) =>
    alice.call<{ rows: ReadonlyArray<{ book: string; found: string; score: number }> }>("query_research", {
      id,
      sql: `SELECT book, snippet(passages, 1, '[', ']', '…', 8) AS found, bm25(passages) AS score
            FROM passages WHERE passages MATCH ? ORDER BY bm25(passages) LIMIT 20`,
      params: [words],
    });

  const { rows } = await search("beekeeper gathers");
  expect(rows).toHaveLength(6);
  expect(rows[0]?.book).toBe("Book 8");
  expect(rows[0]!.score).toBeLessThan(rows[1]!.score);
  expect(rows[1]?.found).toMatch(/\[beekeepers\] were \[gathering\]/);
  expect((await search("zeppelin")).rows).toEqual([]);

  const started = performance.now();
  for (const words of ["honey", "river NEAR stone", "lantern AND harbor", '"the beekeepers"', "cop*"]) await search(words);
  const each = (performance.now() - started) / 5;
  console.log(`a search took ${each} ms`);
  expect(each).toBeLessThan(FAST_ENOUGH_MS);

  const { research } = await alice.call<{ research: { tables: unknown } }>("read_artifact", { id });
  expect(research.tables).toMatchObject([{ name: "passages", rows: PASSAGES }]);
}, 60_000);
