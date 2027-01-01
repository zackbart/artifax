import { env } from "cloudflare:workers";
import { expect, test } from "vitest";
import { createApp } from "../src/server/app.ts";
import { agentFor, type Saved } from "../verify/agent.ts";
import { eavesdrop, harbor } from "../verify/samples.ts";
import { APP, options } from "./options.ts";

const app = createApp(options);

const alice = agentFor({
  url: APP,
  fetch: (url, init) => app.agent(new Request(url, init as RequestInit<never>), "alice@example.com"),
});

const get = (path: string) => app.fetch(new Request(`${APP}/api${path}`));

const put = (path: string, body: unknown) =>
  app.fetch(
    new Request(`${APP}/api${path}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );

const open = async (id: string, path = "", headers: Record<string, string> = {}) => {
  const artifact = await get(`/artifacts/${id}`);
  const { contentUrl } = await artifact.json<{ contentUrl: string }>();
  return app.fetch(new Request(contentUrl + path, { headers }));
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
  --brand-background: #f7f4ec;
  --brand-accent: #b5622d;
  --brand-text: rgb(29 43 36);
  --brand-font-heading: "Fraunces", serif;
  --brand-font-body: "Eave Sans", system-ui, sans-serif;
  --color-forest: #1d3b2e;
  --color-paper: #f7f4ec;
  --color-copper: #b5622d;
  --color-ink: rgb(29 43 36);
  --font-fraunces: "Fraunces", serif;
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
      {
        colors: [
          { ...forest, role: "background" },
          { name: "Paper", value: "#f7f4ec", role: "background" },
          { ...forest, name: "forest" },
        ],
        fonts: [
          { name: "Fraunces", role: "heading" },
          { name: "Georgia", role: "heading" },
        ],
        logos: [{ name: "Main", file: "logo.svg", on: "Sky" }],
      },
      { "brand.css": "" },
    ),
  ).toEqual([
    "brand.json uses logo.svg, which isn't saved in this artifact.",
    "brand.json puts the logo Main on Sky, which isn't the name of one of its colors.",
    "brand.json has more than one --color-forest. Give each its own name.",
    "brand.json gives more than one color the background role. Give each role to one color.",
    "brand.json gives more than one font the heading role. Give each role to one font.",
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

test("a linked brand kit serves live styles and declared assets without leaking unlisted kit files", async () => {
  const kit = await alice.create("Eavesdrop", {
    ...eavesdrop,
    "notes/internal.md": "Private pricing notes",
  });
  const page = await alice.call<Saved & { brandId?: string }>("create_artifact", {
    title: "Spring offer",
    brandId: kit.id,
    files: [
      {
        path: "index.html",
        text: '<!doctype html><img src="_brand/logos/dark.svg"><p>Hello</p>',
      },
    ],
  });
  expect(page.brandId).toBe(kit.id);
  expect(page.problems).toEqual([]);

  const firstHtml = await open(page.id);
  const firstText = await firstHtml.text();
  expect(firstText).toContain(`/_brand/brand.css?v=1">`);
  expect(firstText).toContain(
    `data-artifax-brand-fonts href="https://fonts.googleapis.com/css2?family=Fraunces:wght@400;700&amp;display=swap"`,
  );
  const linkedCss = await (await open(page.id, "_brand/brand.css")).text();
  expect(linkedCss).toContain("--brand-background: #f7f4ec;");
  expect(linkedCss).not.toContain("@import");
  expect(await (await open(page.id, "_brand/logos/dark.svg")).text()).toBe(eavesdrop["logos/dark.svg"]);
  expect(await (await open(page.id, "_brand/fonts/eave.woff2")).text()).toBe(eavesdrop["fonts/eave.woff2"]);

  for (const hidden of ["_brand/brand.json", "_brand/index.html", "_brand/notes/internal.md", "_brand/"]) {
    expect((await open(page.id, hidden)).status).toBe(404);
  }

  const unlistedRef = await alice.call<Saved>("update_artifact", {
    id: page.id,
    basedOn: page.save,
    files: [{ path: "index.html", text: '<iframe src="_brand/notes/internal.md"></iframe>' }],
  });
  expect(unlistedRef.problems).toEqual([
    "index.html uses _brand/notes/internal.md, which isn't saved in this artifact.",
  ]);

  const updatedKit = await alice.save(kit, {
    "brand.json": JSON.stringify({
      colors: [{ name: "Paper", value: "#fff9e6", role: "background" }],
      logos: [{ name: "On light", file: "logos/dark.svg" }],
    }),
    "logos/dark.svg": "<svg>new</svg>",
  });
  expect(updatedKit.save).toBe(2);

  const secondHtml = await open(page.id, "", { "if-none-match": firstHtml.headers.get("etag")! });
  expect(secondHtml.status).toBe(200);
  expect(await secondHtml.text()).toContain(`/_brand/brand.css?v=2">`);
  expect(await (await open(page.id, "_brand/brand.css")).text()).toContain("--brand-background: #fff9e6;");
  expect(await (await open(page.id, "_brand/logos/dark.svg")).text()).toBe("<svg>new</svg>");

  const info = await (
    await get(`/artifacts/${page.id}`)
  ).json<{
    brand: { id: string; title: string; save: number; fonts: string | null } | null;
  }>();
  expect(info.brand).toEqual({ id: kit.id, title: "Eavesdrop", save: 2, fonts: null });

  const brands = await (await get("/brands")).json<ReadonlyArray<{ id: string; title: string; colors: string[] }>>();
  expect(brands).toContainEqual({ id: kit.id, title: "Eavesdrop", colors: ["#fff9e6"] });

  const copy = await alice.call<{ id: string; brandId?: string }>("copy_artifact", { id: page.id, title: "Autumn" });
  expect(copy.brandId).toBe(kit.id);

  const badRef = await alice.call<Saved>("update_artifact", {
    id: page.id,
    basedOn: unlistedRef.save,
    files: [{ path: "index.html", text: '<img src="_brand/logos/missing.svg">' }],
  });
  expect(badRef.problems).toEqual(["index.html uses _brand/logos/missing.svg, which isn't saved in this artifact."]);

  await alice.remove(kit);
  const afterDelete = await (
    await get(`/artifacts/${page.id}`)
  ).json<{
    brandId: string | null;
    brand: unknown;
  }>();
  expect(afterDelete.brandId).toBeNull();
  expect(afterDelete.brand).toBeNull();
  expect((await open(page.id, "_brand/brand.css")).status).toBe(404);
  expect(await (await open(page.id)).text()).not.toContain("data-artifax-brand");
});

test("brand links work on public links, docs, and boards, and refuse invalid attachments", async () => {
  const [first, second] = [
    await alice.create("Eavesdrop", { ...eavesdrop, "notes/secret.txt": "keep private" }),
    await alice.create("Harbor", harbor),
  ];
  const doc = await alice.create("Notes", { "doc.md": "Hello world" });
  const board = await alice.call<Saved>("create_artifact", {
    title: "Directions",
    brandId: first.id,
    files: [
      { path: "board.json", text: JSON.stringify({ rows: [{ title: "Home", items: [{ file: "a.html" }] }] }) },
      { path: "a.html", text: "<!doctype html><style>body{background:var(--brand-background)}</style><p>Hi</p>" },
    ],
  });
  expect(board.problems).toEqual([]);
  expect(await (await open(board.id, "a.html")).text()).toContain("/_brand/brand.css?v=1");

  expect((await put(`/artifacts/${doc.id}/brand`, { brandId: first.id })).status).toBe(200);
  expect(await alice.refusal("update_artifact", { id: doc.id, basedOn: doc.save, brandId: null })).toContain(
    "the title or brand kit",
  );
  const { publicLink } = await (
    await put(`/artifacts/${doc.id}/public`, { isPublic: true })
  ).json<{
    publicLink: string;
  }>();
  expect(await (await app.fetch(new Request(publicLink))).text()).toContain("/_brand/brand.css?v=1");
  expect(await (await app.fetch(new Request(`${publicLink}_brand/brand.css`))).text()).toContain(
    "--brand-background: #f7f4ec;",
  );
  expect((await app.fetch(new Request(`${publicLink}_brand/brand.json`))).status).toBe(404);
  expect((await app.fetch(new Request(`${publicLink}_brand/notes/secret.txt`))).status).toBe(404);

  expect((await put(`/artifacts/${doc.id}/brand`, { brandId: second.id })).status).toBe(200);
  expect(await (await app.fetch(new Request(`${publicLink}_brand/brand.css`))).text()).toContain(
    "--brand-background: #122230;",
  );

  expect((await put(`/artifacts/${first.id}/brand`, { brandId: second.id })).status).toBe(400);
  expect((await put(`/artifacts/${doc.id}/brand`, { brandId: doc.id })).status).toBe(400);
  expect((await put(`/artifacts/${doc.id}/brand`, { brandId: "missing000000000" })).status).toBe(400);
  expect(
    await alice.refusal("create_artifact", {
      title: "Bad",
      files: [
        { path: "_brand/brand.css", text: "" },
        { path: "index.html", text: "hi" },
      ],
    }),
  ).toContain("artifax uses _brand itself");
  expect(
    await alice.refusal("create_artifact", {
      title: "Nested",
      brandId: first.id,
      files: [{ path: "brand.json", text: JSON.stringify({ colors: [forest] }) }],
    }),
  ).toContain("A brand kit can't use another brand kit");

  const legacy = await alice.create("Legacy", { "index.html": "<p>Old</p>" });
  await env.FILES.put("legacy-brand-blob", "legacy css");
  await env.DB.batch([
    env.DB.prepare("INSERT INTO blobs (key, size, expires_at, taken) VALUES ('legacy-brand-blob', 10, NULL, 1)"),
    env.DB.prepare(
      "INSERT INTO files (artifact_id, path, blob_key, changed_in) VALUES (?, '_brand/old.css', 'legacy-brand-blob', 1)",
    ).bind(legacy.id),
  ]);
  expect(await (await open(legacy.id, "_brand/old.css")).text()).toBe("legacy css");
  const cleaned = await alice.call<Saved>("update_artifact", {
    id: legacy.id,
    basedOn: legacy.save,
    remove: ["_brand/old.css"],
  });
  expect(cleaned.problems).toEqual([]);
  expect((await open(legacy.id, "_brand/old.css")).status).toBe(404);
});
