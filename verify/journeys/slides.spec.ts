import { commentOn, discussion, expectPinAt, openComments } from "../commenting.ts";
import { expect, pageContent, test } from "../fixtures.ts";
import { pitch } from "../samples.ts";

interface Threads {
  readonly threads: ReadonlyArray<{ readonly thread: string }>;
}

test("an agent's slides can be read, presented and left with the keyboard", async ({ page, agent, proof }) => {
  const { id, problems } = await agent.create("Spring pitch", pitch);
  expect(problems).toEqual([]);
  await page.goto(`/a/${id}`);
  const content = pageContent(page);
  await expect(content.getByRole("heading", { name: "Clean gutters by April" })).toBeInViewport();
  await proof("reading");

  await page.getByRole("button", { name: "Present" }).click();
  const slide = (name: string) => content.locator(`#${name}`);
  await expect(slide("plan")).toBeHidden();
  const [stage, cover] = [page.viewportSize()!, await slide("cover").boundingBox()];
  expect(Math.round(cover!.width)).toBe(stage.width);
  await page.keyboard.press("ArrowRight");
  await expect(slide("plan")).toBeVisible();
  await expect(slide("cover")).toBeHidden();
  await proof("presenting");
  await page.mouse.click(900, 400);
  await expect(slide("price")).toBeVisible();
  await page.mouse.click(60, 400);
  await expect(slide("plan")).toBeVisible();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowRight");
  await expect(slide("price")).toBeVisible();
  await page.evaluate(() => document.exitFullscreen());
  await expect(slide("cover")).toBeAttached();
  await expect(slide("price")).toBeInViewport();
  await expect(page.getByRole("button", { name: "Present" })).toBeInViewport();
});

test("a comment on a slide names its file, follows it when slides move, and keeps your place", async ({
  page,
  agent,
  proof,
}) => {
  const deck = await agent.create("Spring pitch", pitch);
  await page.goto(`/a/${deck.id}`);
  const content = pageContent(page);
  await openComments(page);
  const price = content.getByRole("heading", { name: "$180 a visit" });
  await price.scrollIntoViewIfNeeded();
  await commentOn(page, () => price.click(), "Too high");
  const { threads } = await agent.call<Threads>("list_comments", { id: deck.id });
  expect(threads).toMatchObject([{ about: { page: "slides/price.html", element: "h2", words: "$180 a visit" } }]);

  await price.evaluate((heading) => heading.closest(".slide")?.scrollIntoView({ block: "center" }));
  await agent.save(deck, {
    "deck.json": JSON.stringify({ slides: ["cover", "price", "plan"] }),
    "slides/cover.html": "<h1>Clean gutters by May</h1>",
  });
  await expect(content.locator("section").nth(1)).toHaveId("price");
  await expect(content.locator("#price")).toBeInViewport({ ratio: 1 });
  await expectPinAt(page, 1, price);
  await expect(discussion(page, "Too high")).not.toContainText(/changed|On slides/);
  await proof("after a reorder");

  await agent.call("update_artifact", {
    id: deck.id,
    basedOn: deck.save + 1,
    files: [{ path: "deck.json", text: '{"slides":["cover","plan"]}' }],
    remove: ["slides/price.html"],
  });
  await expect(discussion(page, "Too high")).toContainText("On slides/price.html, which was removed");
});

test("slides print one to a page at full size", async ({ page, agent, request }) => {
  const { id } = await agent.create("Spring pitch", pitch);
  await page.goto(`/a/${id}`);
  await pageContent(page)
    .locator("body")
    .evaluate(() => (window.print = () => document.body.append("asked to print")));
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Save as PDF" }).click();
  await expect(pageContent(page).getByText("asked to print")).toBeAttached();

  const artifact = (await (await request.get(`/api/artifacts/${id}`)).json()) as { contentUrl: string };
  await page.goto(artifact.contentUrl);
  const pdf = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString("latin1");
  expect(pdf.match(/\/MediaBox \[[^\]]*\]/g)).toEqual(Array.from({ length: 3 }, () => "/MediaBox [0 0 1440 810]"));
  expect(pdf).toContain("/Title (Spring pitch)");
});

test("slides fit a phone, and can be presented without full screen", async ({ page, agent, proof }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.addInitScript(() => (Element.prototype.requestFullscreen = async () => Promise.reject(new Error("no"))));
  const { id } = await agent.create("Spring pitch", pitch);
  await page.goto(`/a/${id}`);
  const content = pageContent(page);
  await expect(content.getByRole("heading", { name: "Clean gutters by April" })).toBeInViewport();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await proof("phone");
  await page.getByRole("button", { name: "Present" }).click();
  await expect(content.locator("#plan")).toBeHidden();
  await proof("presenting on a phone");
  await page.getByRole("button", { name: "Done" }).click();
  await expect(content.locator("#plan")).toBeVisible();
  await page.getByRole("button", { name: "Present" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Done" })).toBeHidden();
});

test("slides can't be presented or printed until they've loaded", async ({ page, agent }) => {
  const arrive: Array<() => Promise<void>> = [];
  await page.route("https://fonts.googleapis.com/**", (route) => {
    arrive.push(() => route.fulfill({ contentType: "text/css", body: "" }));
  });
  const font = '@import url("https://fonts.googleapis.com/css2?family=Inter");';
  const { id } = await agent.create("Spring pitch", { ...pitch, "deck.css": font });
  await page.goto(`/a/${id}`);
  await expect.poll(() => arrive.length).toBe(1);
  await expect(page.getByRole("button", { name: "Present" })).toBeDisabled();
  await page.getByRole("button", { name: "More" }).click();
  await expect(page.getByRole("menuitem", { name: "Save as PDF" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await arrive[0]!();
  await page.getByRole("button", { name: "Present" }).click();
  await expect(pageContent(page).locator("#plan")).toBeHidden();
});

test("a deck's own styles can't change the size of its slides", async ({ page, agent }) => {
  const css =
    ".slide { width: 50%; height: auto; margin: 3rem; transform: none; box-sizing: content-box; padding: 90px }";
  const { id } = await agent.create("Spring pitch", { ...pitch, "deck.css": css });
  await page.goto(`/a/${id}`);
  const shape = await pageContent(page).locator("#cover").boundingBox();
  expect(shape!.width / shape!.height).toBeCloseTo(16 / 9, 2);
  expect(shape!.width).toBeGreaterThan(1200);
  await page.getByRole("button", { name: "Present" }).click();
  await expect
    .poll(async () => Math.round((await pageContent(page).locator("#cover").boundingBox())!.width))
    .toBe(page.viewportSize()!.width);
});
