import { mkdir, writeFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures.ts";
import { eavesdrop, homePages, pitch } from "../samples.ts";

const PROOF = ".verify/proof/what-agents-see";
const FOREST = [29, 59, 46];
const COPPER = [181, 98, 45];
const PAPER = [247, 244, 236];
const OUTLINE = [206, 207, 202];

const keep = async (name: string, pictures: ReadonlyArray<string>) => {
  await mkdir(PROOF, { recursive: true });
  for (const [index, picture] of pictures.entries()) {
    const path = `${PROOF}/${name}-${index + 1}.jpg`;
    await writeFile(path, Buffer.from(picture, "base64"));
    console.log(path);
  }
};

const pixels = (page: Page, picture: string | undefined, spots: ReadonlyArray<readonly [x: number, y: number]>) =>
  page.evaluate(
    async ([data, places]) => {
      const image = new Image();
      image.src = `data:image/jpeg;base64,${data}`;
      await image.decode();
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      return places.map(([x, y]) => Array.from(context.getImageData(x, y, 1, 1).data.slice(0, 3)));
    },
    [picture ?? "", spots] as const,
  );

const expectColors = (found: ReadonlyArray<ReadonlyArray<number>>, wanted: ReadonlyArray<ReadonlyArray<number>>) => {
  const furthest = found.flatMap((color, at) => color.map((part, index) => Math.abs(part - wanted[at]![index]!)));
  expect(Math.max(...furthest), JSON.stringify(found)).toBeLessThan(8);
};

test("an agent sees every design on its board, large and small", async ({ page, agent }) => {
  const { id } = await agent.create("Home pages", homePages);
  const all = await agent.look({ id });
  await keep("board", all.pictures);
  expect(all.problems).toEqual([]);
  expectColors(
    await pixels(page, all.pictures[0], [
      [40, 400],
      [840, 400],
      [40, 900],
      [300, 900],
      [40, 1300],
      [400, 641],
    ]),
    [FOREST, COPPER, FOREST, COPPER, PAPER, OUTLINE],
  );
});

test("looking at a whole board says what's wrong with each design on it", async ({ agent }) => {
  const page = (html: string) => `<!doctype html><body style="margin: 0">${html}`;
  const { id } = await agent.create("Faults", {
    "board.json": JSON.stringify({
      rows: [
        {
          items: [
            { file: "long.html", title: "Fits", width: 600 },
            { file: "long.html", title: "Cropped", width: 700, height: 500 },
            { file: "wide.html", width: 390 },
            { file: "screen.html", width: 800 },
            { file: "short.html", width: 500 },
          ],
        },
      ],
    }),
    "long.html": page('<div style="height: 2100px; background: gold"></div>'),
    "wide.html": page('<div style="width: 640px; height: 100px">wide</div><script>nothing.here()</script>'),
    "screen.html": page('<div style="height: 100vh">Hero</div><div style="height: 300px">More</div>'),
    "short.html": page('<div style="height: 120px">Small</div>'),
  });
  const { problems, pictures } = await agent.look({ id });
  await keep("faults", pictures);
  expect(problems.toSorted()).toEqual([
    "ReferenceError: nothing is not defined",
    "long.html at 700 wide shows only the top 500 of its 2100 pixels. To show all of it, make it fit, or leave its height out of board.json if it can be any length.",
    "screen.html at 800 wide shows only the top 900 of its 1200 pixels. To show all of it, stop sizing things in it with vh, which makes it grow with the screen.",
    "wide.html at 390 wide needs 640, so people have to scroll sideways.",
  ]);
  const one = await agent.look({ id, path: "long.html", width: 700 });
  expect(one.problems).toEqual([expect.stringMatching(/^The board shows the top 500 .* 2100 pixels/)]);
});

test("an agent learns that a slide is cut off, and sees the one it asks for", async ({ page, agent }) => {
  const plan = pitch["slides/plan.html"] + "<p>One more line</p>".repeat(9);
  const { id } = await agent.create("Pitch", { ...pitch, "slides/plan.html": plan });
  const deck = await agent.look({ id });
  await keep("slides", deck.pictures);
  expect(deck.pictures).toHaveLength(2);
  expect(deck.problems).toEqual([expect.stringMatching(/^slides\/plan\.html is cut off/)]);
  const cover = await agent.look({ id, path: "slides/cover.html" });
  await keep("cover", cover.pictures);
  expect(cover.pictures).toHaveLength(1);
  expectColors(
    await pixels(page, cover.pictures[0], [
      [2, 2],
      [1437, 807],
    ]),
    [FOREST, FOREST],
  );
});

test("an agent hears about script errors, missing files and sideways scrolling, a piece of the page at a time", async ({
  agent,
}) => {
  const { id } = await agent.create("Broken", {
    "index.html": `<!doctype html><link rel="stylesheet" href="css/gone.css"><h1>Hello</h1>
<div style="width: 900px; height: 6000px; background: linear-gradient(red, blue)"></div><script>console.error("No data", 7); nothing.here()</script>`,
  });
  const top = await agent.look({ id, width: 390 });
  await keep("broken", top.pictures);
  expect(top.pictures).toHaveLength(3);
  expect(top.shown).toMatch(/^0 to 3900 of 6\d+ .* from: 3900 to see more/);
  expect(top.problems).toEqual([
    expect.stringMatching(/^index\.html is 9\d\d wide on a screen that's 390/),
    expect.stringMatching(/^css\/gone\.css: .*404/),
    "No data 7",
    "ReferenceError: nothing is not defined",
  ]);
  const rest = await agent.look({ id, width: 390, from: 5400 });
  expect(rest.pictures).toHaveLength(1);
  expect(rest.shown).not.toContain("see more");
  expect(await agent.refusal("look_at_artifact", { id, width: 390, from: 99_999 })).toContain("pixels tall");
  const kit = await agent.create("Eavesdrop", eavesdrop);
  await keep("brand-kit", (await agent.look({ id: kit.id })).pictures);
});

test("an agent looks at one view of a page by its ? or #", async ({ agent }) => {
  const { id } = await agent.create("Views", {
    "index.html": `<!doctype html><body style="margin: 0"><script>
      const tall = location.hash === "#/tall" ? 3210 : new URLSearchParams(location.search).get("tall") ?? 100;
      document.body.append(Object.assign(document.createElement("div"), { style: "height:" + tall + "px" }));
    </script>`,
  });
  const heightOf = async (path?: string) =>
    Number(/of (\d+) pixels/.exec((await agent.look({ id, ...(path !== undefined && { path }) })).shown)?.[1]);
  expect(await heightOf()).toBe(900);
  expect(await heightOf("index.html?tall=2345")).toBe(2345);
  expect(await heightOf("index.html#/tall")).toBe(3210);
  expect(await agent.refusal("look_at_artifact", { id, path: "nope.html?tall=1" })).toContain(
    "There is no nope.html in",
  );
  const deck = await agent.create("Pitch", pitch);
  expect((await agent.look({ id: deck.id, path: "slides/cover.html#top" })).shown).toContain("of 1080 pixels");
});
