import { env } from "cloudflare:workers";
import { expect, test } from "vitest";
import { createApp } from "../src/server/app.ts";
import { agentFor, type Saved } from "../verify/agent.ts";
import { eavesdrop } from "../verify/samples.ts";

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

const open = async (id: string, path = "") => {
  const artifact = await app.fetch(new Request(`${APP}/api/artifacts/${id}`));
  const { contentUrl } = await artifact.json<{ contentUrl: string }>();
  return app.fetch(new Request(contentUrl + path));
};

const problemsWith = async (brand: unknown, files: Record<string, string> = {}) =>
  (await alice.create("Brand", { "brand.json": JSON.stringify(brand), ...files })).problems;

const forest = { name: "Forest", value: "#1d3b2e" };

test("a brand kit makes its own page and a stylesheet other work can use", async () => {
  const kit = await alice.create("Eavesdrop <brand>", eavesdrop);
  expect(kit.problems).toEqual([]);
  const html = await (await open(kit.id)).text();
  expect(html).toContain("<h1>Eavesdrop &lt;brand></h1>");
  expect(html).toContain("Talk like a neighbor");

  const style = await open(kit.id, "brand.css");
  expect(style.headers.get("content-type")).toBe("text/css; charset=utf-8");
  expect(await style.text())
    .toBe(`@import url("https://fonts.googleapis.com/css2?family=Fraunces:wght@400;700&display=swap");
@font-face { font-family: "Eave Sans"; font-weight: 400; font-display: swap; src: url("fonts/eave.woff2"); }
:root {
  --color-forest: #1d3b2e;
  --color-paper: #f7f4ec;
  --color-copper: #b5622d;
  --color-ink: rgb(29 43 36);
  --font-fraunces: "Fraunces", system-ui, sans-serif;
  --font-eave-sans: "Eave Sans", system-ui, sans-serif;
}
`);
  expect((await open((await alice.create("Page", { "index.html": "x" })).id, "brand.css")).status).toBe(404);
});

test("saving a brand kit says what's wrong with it", async () => {
  const [unreadable] = await problemsWith({ colors: [{ name: "Forest", value: "red; } body { display: none" }] });
  expect(unreadable).toMatch(/^brand\.json can't be read.*Write the color like #1d3b2e.*Write it like this: \{/s);
  expect((await problemsWith("nope"))[0]).toContain("brand.json can't be read");
  expect(
    await problemsWith(
      { colors: [forest, { ...forest, name: "forest" }], logos: [{ name: "Main", file: "logo.svg", on: "Sky" }] },
      { "brand.css": "" },
    ),
  ).toEqual([
    "brand.json uses logo.svg, which isn't saved in this artifact.",
    "brand.json puts the logo Main on Sky, which isn't the name of one of its colors.",
    "brand.json has more than one --color-forest. Give each its own name.",
    "brand.css is made from brand.json. Remove yours so it stays up to date.",
  ]);
});

test.each([
  ["a color", { colors: [{ name: "Sky", value: 'url("https://evil.example")' }] }],
  ["a font", { colors: [forest], fonts: [{ name: 'A"; } body { color: red' }] }],
  ["a file", { colors: [forest], fonts: [{ name: "A", files: [{ file: "../x.woff2" }] }] }],
])("%s can't smuggle anything into the stylesheet", async (_, brand) => {
  const kit = await alice.create("Brand", { "brand.json": JSON.stringify(brand) });
  expect(kit.problems[0]).toContain("can't be read");
  expect(await (await open(kit.id, "brand.css")).text()).toBe("");
});

test("an agent brings a brand into new work without rewriting or uploading it", async () => {
  const kit = await alice.create("Eavesdrop", eavesdrop);
  const page = await alice.call<Saved>("create_artifact", {
    title: "Spring offer",
    files: [
      { path: "index.html", text: '<link rel="stylesheet" href="brand.css"><img src="logo.svg">' },
      { path: "brand.css", from: kit.id },
      { path: "logo.svg", from: kit.id, file: "logos/dark.svg" },
    ],
  });
  expect(page.problems).toEqual([]);
  const before = await (await open(page.id, "brand.css")).text();
  expect(before).toContain("--color-forest: #1d3b2e");
  await alice.save(kit, { "brand.json": JSON.stringify({ colors: [{ ...forest, value: "#000000" }] }) });
  await alice.remove(kit);
  expect(await (await open(page.id, "brand.css")).text()).toBe(before);
  expect(await (await open(page.id, "logo.svg")).text()).toBe(eavesdrop["logos/dark.svg"]);

  const files = [{ path: "x.svg", from: page.id, file: "gone.svg" }];
  expect(await alice.refusal("update_artifact", { id: page.id, basedOn: 1, files })).toContain(
    `There is no gone.svg in artifact ${page.id}`,
  );
});
