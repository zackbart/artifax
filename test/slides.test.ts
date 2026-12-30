import { env } from "cloudflare:workers";
import { expect, test } from "vitest";
import { createApp } from "../src/server/app.ts";
import { agentFor } from "../verify/agent.ts";

const APP = "https://pages.example.com";

const app = createApp({
  db: env.DB,
  files: env.FILES,
  assets: { fetch: async () => new Response("") } as unknown as Fetcher,
  appOrigin: APP,
  contentOrigin: "https://pages-content.example.net",
  linkKey: "test-key-test-key-test-key-test-key",
  identify: async () => ({ ok: true, author: "alice@example.com" }),
});

const alice = agentFor({
  url: APP,
  fetch: (url, init) => app.agent(new Request(url, init as RequestInit<never>), "alice@example.com"),
});

const deck = (...slides: ReadonlyArray<unknown>) => JSON.stringify({ slides });

const open = async (id: string, headers: Record<string, string> = {}) => {
  const artifact = await app.fetch(new Request(`${APP}/api/artifacts/${id}`));
  const { contentUrl } = await artifact.json<{ contentUrl: string }>();
  return app.fetch(new Request(contentUrl, { headers }));
};

test("slides open as one page, in the order the deck gives", async () => {
  const pitch = await alice.create("Q&A <pitch>", {
    "deck.json": deck("cover", "plan"),
    "deck.css": ".slide { background: navy }",
    "slides/plan.html": "<h2>Plan</h2>",
    "slides/cover.html": "<h1>Cover</h1>",
  });
  expect(pitch.problems).toEqual([]);
  const first = await open(pitch.id);
  const html = await first.text();
  expect(html).toMatch(/id="cover".*<h1>Cover<\/h1>.*id="plan".*<h2>Plan<\/h2>/s);
  expect(html).toContain("<title>Q&amp;A &lt;pitch></title>");
  expect(html.indexOf("/bridge.js")).toBeLessThan(html.indexOf("/slides.css"));
  expect(html.indexOf("/slides.css")).toBeLessThan(html.indexOf('"deck.css"'));
  expect(first.headers.get("content-security-policy")).toContain("sandbox allow-scripts");

  const etag = first.headers.get("etag") ?? "";
  expect((await open(pitch.id, { "if-none-match": etag })).status).toBe(304);
  await alice.save(pitch, { "deck.json": deck("plan", "cover") });
  const reordered = await open(pitch.id, { "if-none-match": etag });
  expect(await reordered.text()).toMatch(/id="plan".*id="cover"/s);
});

const problemsWith = async (files: Record<string, string>) => (await alice.create("Deck", files)).problems;

test("saving slides says what people won't see, and how to fix it", async () => {
  expect(await problemsWith({ "deck.json": "nope" })).toEqual([
    'deck.json lists no slides, so the deck is empty. Write it as {"slides":["cover","plan"]}, where each name is a file such as slides/cover.html.',
  ]);
  expect(
    await problemsWith({
      "deck.json": deck("cover", "The Plan", "gone"),
      "slides/cover.html": '<html><img src="assets/logo.png"><img src="logo.png"></html>',
      "slides/extra.html": "<p>Extra</p>",
      "assets/logo.png": "x",
    }),
  ).toEqual([
    `deck.json lists "The Plan", which can't be a slide's name. Use lowercase letters, numbers and dashes, starting with a letter.`,
    "deck.json lists gone, but slides/gone.html isn't saved. Save it or take it out.",
    "slides/extra.html isn't listed in deck.json, so nobody sees it. List it or remove it.",
    "slides/cover.html has html, head, body or main tags. Keep only what goes on the slide.",
    "slides/cover.html uses logo.png, which isn't saved in this artifact.",
  ]);
});

test.each([
  ["an open section", "<section><h2>Two</h2>"],
  ["a section closed twice", "<h2>Two</h2></section><p>Out</p>"],
  ["an open comment", "<h2>Two</h2><!-- note"],
  ["an open script", "<h2>Two</h2><script>let a = 1;"],
])("a slide with %s is named, because it breaks the next one", async (_, two) => {
  const files = { "deck.json": deck("one", "two", "three"), "slides/one.html": "<p>One", "slides/three.html": "Three" };
  expect(await problemsWith({ ...files, "slides/two.html": two })).toEqual([
    "slides/two.html opens or closes a tag too many, which breaks the slides after it.",
  ]);
});
