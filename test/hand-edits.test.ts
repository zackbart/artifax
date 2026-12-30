import { expect, test } from "vitest";
import { createApp } from "../src/server/app.ts";
import { findWords } from "../src/server/words.ts";
import { agentFor } from "../verify/agent.ts";
import { APP, options } from "./options.ts";

const app = createApp({
  ...options,
  identify: async () => ({ ok: true, author: "bob@example.com" }),
});

const alice = agentFor({
  url: APP,
  fetch: (url, init) => app.agent(new Request(url, init as RequestInit<never>), "alice@example.com"),
});

const send = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  app.fetch(
    new Request(`${APP}/api/artifacts/${path}`, {
      method,
      headers: { "content-type": "application/json", ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );

const fileOf = async (id: string, path: string) => {
  const { files } = await alice.call<{ files: Array<{ path: string; text?: string }> }>("read_artifact", {
    id,
    paths: [path],
  });
  return files.find((file) => file.path === path)?.text;
};

const PAGE = { page: "index.html", nth: 0, of: 1 };

test.each([
  ["plain words", "<h1>Old</h1><p>Rest</p>", "Old", "<h1>New &amp; &lt;b></h1><p>Rest</p>"],
  ["words written with codes", "<p>Fish &amp; chips&nbsp;</p>", "Fish & chips\u00a0", "<p>New &amp; &lt;b>&nbsp;</p>"],
  ["words on their own line", "<p>\r\n  Old\r\n</p>", "\n  Old\n", "<p>\r\n  New &amp; &lt;b>\r\n</p>"],
  ["words next to a tag", "<p>Old <em>em</em></p>", "Old ", "<p>New &amp; &lt;b> <em>em</em></p>"],
  ["words with a loose <", "<p>1 < 2</p>", "1 < 2", "<p>New &amp; &lt;b></p>"],
  ["words that end the page", "<body>Old</body>\n</html>\n", "Old\n\n", "<body>New &amp; &lt;b></body>\n</html>\n"],
  ["words with a loose < that end the page", "<body>1 < 2</body>\n", "1 < 2\n", "<body>New &amp; &lt;b></body>\n"],
  ["spaces written as numbers", "<b>&#160;Old&#xA0;</b>", "\u00a0Old\u00a0", "<b>&#160;New &amp; &lt;b>&#xA0;</b>"],
  ["words in a drawing", "<svg><text>Old</text></svg>", "Old", "<svg><text>New &amp; &lt;b></text></svg>"],
  [
    "words also in a script",
    "<p>Old</p><script>'Old'</script>",
    "Old",
    "<p>New &amp; &lt;b></p><script>'Old'</script>",
  ],
  ["words also in the title", "<title>Old</title><p>Old</p>", "Old", "<title>Old</title><p>New &amp; &lt;b></p>"],
])("changing %s leaves every other letter of the file alone", (_, source, words, expected) => {
  expect(findWords(source, false, { ...PAGE, words })?.("New & <b>")).toBe(expected);
});

test("words that repeat are told apart by their order, and only when the counts agree", () => {
  const source = "<p>$180</p><p>$180</p>";
  expect(findWords(source, false, { ...PAGE, words: "$180", nth: 1, of: 2 })?.("$160")).toBe("<p>$180</p><p>$160</p>");
  for (const { nth, of } of [
    { nth: 0, of: 1 },
    { nth: 2, of: 3 },
    { nth: 2, of: 2 },
  ]) {
    expect(findWords(source, false, { ...PAGE, words: "$180", nth, of })).toBeUndefined();
  }
  for (const words of ["", " ", "80", "gone"])
    expect(findWords("<p> </p><p>180", false, { ...PAGE, words })).toBeUndefined();
});

test("words after a space artifax can't place are left alone", () => {
  expect(findWords("<b>&ensp;Old</b>", false, { ...PAGE, words: "\u2002Old" })).toBeUndefined();
});

test("a slide is read as part of a page, so a stray table cell matches what people see", () => {
  const source = "<td>Old</td>";
  expect(findWords(source, true, { ...PAGE, words: "Old" })?.("New")).toBe("<td>New</td>");
});

test("a person changes words and the title, and an agent's old copy is refused", async () => {
  const plan = await alice.create("Plan", { "index.html": "<h1>Plan</h1><p>$180</p>", "a.css": "p{}" });
  const words = { ...PAGE, words: "$180" };
  expect(await (await send("POST", `${plan.id}/words/find`, words)).json()).toEqual({ found: true });
  const changed = await send("PUT", `${plan.id}/words`, { ...words, save: plan.save, to: " $160 " });
  expect(await changed.json()).toMatchObject({ save: 2, createdBy: "alice@example.com", updatedBy: "bob@example.com" });
  expect(await fileOf(plan.id, "index.html")).toBe("<h1>Plan</h1><p>$160</p>");
  const renamed = await send("PUT", `${plan.id}/title`, { title: "Spring plan" });
  expect(await renamed.json()).toMatchObject({ save: 3, title: "Spring plan" });
  const refusal = await alice.refusal("update_artifact", { id: plan.id, basedOn: 1, title: "Old" });
  expect(refusal).toContain("Changed since: index.html.");
});

test("people changing different words at the same moment all keep their change", async () => {
  const plan = await alice.create("Plan", { "index.html": "<p>one</p><p>two</p><p>three</p>" });
  const answers = await Promise.all(
    ["one", "two", "three"].map((words) =>
      send("PUT", `${plan.id}/words`, { ...PAGE, words, save: plan.save, to: words.toUpperCase() }),
    ),
  );
  expect(answers.map(({ status }) => status)).toEqual([200, 200, 200]);
  expect(await fileOf(plan.id, "index.html")).toBe("<p>ONE</p><p>TWO</p><p>THREE</p>");
});

test("a burst of renames all land, or say they didn't", async () => {
  const plan = await alice.create("Plan", { "index.html": "<p>x</p>" });
  const answers = await Promise.all(
    Array.from({ length: 10 }, (_, at) => send("PUT", `${plan.id}/title`, { title: `Plan ${at}` })),
  );
  const landed = answers.filter(({ status }) => status === 200).length;
  expect(answers.every(({ status }) => status === 200 || status === 503)).toBe(true);
  expect(landed).toBeGreaterThan(5);
  expect(await alice.call("read_artifact", { id: plan.id })).toMatchObject({ save: 1 + landed });
});

test("repeated words on a page that changed since are refused, because their order may have changed", async () => {
  const rows = (first: string, second: string) => `<p>${first} <b>$10</b></p><p>${second} <b>$10</b></p>`;
  const prices = await alice.create("Prices", { "index.html": rows("A", "B"), "a.css": "" });
  const change = (save: number) =>
    send("PUT", `${prices.id}/words`, { page: "index.html", words: "$10", nth: 0, of: 2, save, to: "$20" });
  const restyled = await alice.save(prices, { "a.css": "p{}" });
  const swapped = await alice.save(restyled, { "index.html": rows("B", "A") });
  expect((await change(restyled.save)).status).toBe(409);
  expect(await fileOf(prices.id, "index.html")).toBe(rows("B", "A"));
  const again = await alice.save(swapped, { "a.css": "" });
  expect((await change(swapped.save)).status).toBe(200);
  expect(again.save).toBeGreaterThan(swapped.save);
  expect(await fileOf(prices.id, "index.html")).toBe(rows("B", "A").replace("$10", "$20"));
});

test("fixing words keeps a file's byte order mark, and a file that isn't text is left alone", async () => {
  const marked = await alice.create("Marked", { "index.html": "\uFEFF<p>Old</p>" });
  await send("PUT", `${marked.id}/words`, { ...PAGE, words: "Old", save: 1, to: "New" });
  await alice.call("edit_artifact", {
    id: marked.id,
    path: "index.html",
    edits: [{ find: "<p>New", replace: "<p>Newer" }],
  });
  const { contentUrl } = await (await send("GET", marked.id)).json<{ contentUrl: string }>();
  const bytes = await (await app.fetch(new Request(contentUrl))).bytes();
  expect(new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)).toMatch(/^\uFEFF.*<p>Newer<\/p>$/);

  const { link } = await alice.call<{ link: string }>("create_upload_link");
  const body = new Uint8Array([...new TextEncoder().encode("<p>Old</p>"), 0xe9]);
  const sent = await app.fetch(
    new Request(link, { method: "PUT", body, headers: { "content-length": String(body.length) } }),
  );
  const files = [{ path: "index.html", ...(await sent.json<{ upload: string }>()) }];
  const garbled = await alice.call<{ id: string }>("create_artifact", { title: "Garbled", files });
  expect((await send("PUT", `${garbled.id}/words`, { ...PAGE, words: "Old", save: 1, to: "New" })).status).toBe(409);
  expect(await alice.refusal("read_artifact", { id: garbled.id, paths: ["index.html"] })).toContain("isn't text");
});

test("what can't be changed by hand is refused, and nothing is saved", async () => {
  const deck = await alice.create("Deck", {
    "deck.json": '{"slides":["cover"]}',
    "slides/cover.html": "<h1>Hi</h1>",
    "notes.txt": "Hi",
  });
  const hi = { page: "slides/cover.html", words: "Hi", nth: 0, of: 1, save: deck.save };
  const refusals: ReadonlyArray<readonly [status: number, body: object]> = [
    [409, { ...hi, words: "Gone" }],
    [409, { ...hi, page: "notes.txt" }],
    [409, { ...hi, page: "deck.json", words: '{"slides":["cover"]}' }],
    [409, { ...hi, page: "slides/gone.html" }],
    [400, { ...hi, to: "  " }],
    [400, { ...hi, to: "x".repeat(10_001) }],
  ];
  for (const [status, body] of refusals) {
    expect((await send("PUT", `${deck.id}/words`, { to: "New", ...body })).status).toBe(status);
  }
  expect((await send("PUT", `${deck.id}/title`, { title: " " })).status).toBe(400);
  expect((await send("PUT", "missing/words", { ...hi, to: "New" })).status).toBe(404);
  expect((await send("PUT", `${deck.id}/words`, { ...hi, to: "New" }, { origin: "null" })).status).toBe(403);
  expect(await alice.call("read_artifact", { id: deck.id })).toMatchObject({ save: 1 });
});

test("a copy is its own artifact, and neither one changes the other", async () => {
  const original = await alice.create("Pitch", { "index.html": "<h1>Hi</h1>", "logo.svg": "<svg></svg>" });
  const copy = await (await send("POST", `${original.id}/copy`)).json<{ id: string }>();
  expect(copy).toMatchObject({ title: "Copy of Pitch", save: 1, createdBy: "bob@example.com" });
  const named = await alice.call<{ id: string }>("copy_artifact", { id: original.id, title: "Pitch for the bakery" });
  expect(named).toMatchObject({ title: "Pitch for the bakery", createdBy: "alice@example.com" });

  await send("PUT", `${copy.id}/words`, { ...PAGE, words: "Hi", save: 1, to: "Hello" });
  await alice.call("delete_artifact", { id: original.id });
  expect(await fileOf(copy.id, "index.html")).toBe("<h1>Hello</h1>");
  expect(await fileOf(named.id, "index.html")).toBe("<h1>Hi</h1>");
  expect(await fileOf(copy.id, "logo.svg")).toBe("<svg></svg>");
  expect((await send("POST", `${original.id}/copy`)).status).toBe(404);
});
