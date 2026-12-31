import type { Page } from "@playwright/test";
import { commentOn, discussion, expectPinAt, openComments, pin } from "../commenting.ts";
import { expect, pageContent, test } from "../fixtures.ts";
import { homePages } from "../samples.ts";

const design = (page: Page, item: string) => pageContent(page).locator(`#item-${item} iframe`).contentFrame();
const zoom = (page: Page) => pageContent(page).getByRole("status");

test("someone looks over a board, then opens one design and uses it", async ({ page, agent, proof }) => {
  const saved = await agent.create("Home pages", homePages);
  await page.goto(`/a/${saved.id}`);
  const board = pageContent(page);
  await expect(design(page, "home-a").getByRole("heading", { name: "Clean gutters" })).toBeVisible();
  await expect(design(page, "home-b-390").getByRole("heading", { name: "Your gutters" })).toBeVisible();
  await expect(zoom(page)).toHaveText(/^[34]\d%$/);
  const spare = await design(page, "home-a")
    .locator("html")
    .evaluate((root) => innerHeight - root.scrollHeight);
  expect(spare).toBe(0);
  await proof("all of it");

  await board.getByRole("button", { name: "A, quiet" }).click();
  await expect(zoom(page)).toHaveText(/^8\d%$/);
  const button = design(page, "home-a").getByRole("button");
  await button.click();
  await expect(button).toHaveText("Booked");
  await proof("one design");

  await agent.save(saved, { "home-a.html": homePages["home-a.html"].replace("no fuss", "no ladder") });
  await expect(design(page, "home-a").getByRole("heading", { name: "no ladder" })).toBeVisible();
  await expect(zoom(page)).toHaveText(/^8\d%$/);
  await expect(design(page, "home-a").getByRole("heading", { name: "no ladder" })).toBeInViewport();

  await board.getByRole("button", { name: "Show all" }).click();
  await expect(zoom(page)).toHaveText(/^[34]\d%$/);
  await page.setViewportSize({ width: 700, height: 800 });
  await expect(zoom(page)).toHaveText(/^2\d%$/);
});

test("someone moves around by dragging and zooms to where they point", async ({ page, agent }) => {
  const { id } = await agent.create("Home pages", homePages);
  await page.goto(`/a/${id}`);
  const board = pageContent(page);
  await expect(zoom(page)).toHaveText(/^[34]\d%$/);
  const target = board.locator("#item-home-b");
  await expect
    .poll(() =>
      design(page, "home-b")
        .locator("html")
        .evaluate((root) => Math.floor(innerHeight - root.getBoundingClientRect().height)),
    )
    .toBe(0);
  const middleOf = async () => {
    const box = (await target.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const before = await middleOf();
  await page.mouse.move(before.x, before.y);
  await page.keyboard.down("Control");
  for (let turn = 0; turn < 4; turn += 1) await page.mouse.wheel(0, -30);
  await page.keyboard.up("Control");
  await expect(zoom(page)).toHaveText(/^13\d%$/);
  const after = await middleOf();
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(4);

  await page.mouse.down();
  await page.mouse.move(before.x - 200, before.y - 120, { steps: 5 });
  await page.mouse.up();
  const moved = await middleOf();
  expect(Math.round(moved.x - after.x)).toBe(-200);
  expect(Math.round(moved.y - after.y)).toBe(-120);
  await expect(zoom(page)).toHaveText(/^13\d%$/);
});

test("people comment on part of a design, and its pin stays with it", async ({ page, agent, proof }) => {
  const saved = await agent.create("Home pages", homePages);
  await page.goto(`/a/${saved.id}`);
  await openComments(page);
  const phone = design(page, "home-b-390").getByRole("button");
  await commentOn(page, () => phone.click(), "Too low on a phone.");
  await expect(phone).toHaveText("Book a visit");
  await commentOn(page, () => design(page, "home-a").getByRole("heading", { level: 1 }).click(), "Say the price.");
  await commentOn(page, () => pageContent(page).getByRole("img", { name: "Logo" }).click(), "Bigger.");
  await expectPinAt(page, 1, phone);
  await expectPinAt(page, 2, design(page, "home-a").getByRole("heading", { level: 1 }));
  await expect(pin(page, 3)).toBeVisible();
  await proof("three comments");

  await discussion(page, "Too low on a phone.").getByRole("button").first().click();
  await expect(phone).toBeInViewport();
  await expectPinAt(page, 1, phone);
  await proof("taken to it");

  const { threads } = await agent.call<{ threads: ReadonlyArray<unknown> }>("list_comments", { id: saved.id });
  expect(threads).toMatchObject([
    { about: { page: "home-b.html", width: 390, words: "Book a visit" } },
    { about: { page: "home-a.html", width: 1440 } },
    { about: { page: "index.html" } },
  ]);
});

test("someone fixes words in a design by hand", async ({ page, agent, proof }) => {
  const saved = await agent.create("Home pages", homePages);
  await page.goto(`/a/${saved.id}`);
  await page.getByRole("button", { name: "Edit" }).click();
  await design(page, "home-a").getByRole("heading", { level: 1 }).click();
  const words = page.getByRole("complementary", { name: "Edit" }).getByLabel("New words");
  await expect(words).toHaveValue("Clean gutters, no fuss");
  await words.fill("Clean gutters, every time");
  await proof("fixing");
  await page.keyboard.press("Enter");
  for (const item of ["home-a", "home-a-390"]) {
    await expect(design(page, item).getByRole("heading", { name: "every time" })).toBeVisible();
  }
});

test("a client opens a shared board on a phone", async ({ page, agent, browser, proof }) => {
  const { id } = await agent.create("Home pages", homePages);
  const { publicLink } = await (
    await page.request.put(`/api/artifacts/${id}/public`, { data: { isPublic: true } })
  ).json();
  const outside = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true });
  const client = await outside.newPage();
  await client.goto(publicLink);
  const phone = client.locator("#item-home-a-390");
  await expect(phone.locator("iframe").contentFrame().getByRole("heading", { level: 1 })).toBeVisible();
  await client.screenshot({ path: ".verify/proof/board-phone-all.png" });
  await phone.getByRole("button").first().tap();
  await expect(client.getByRole("status")).toHaveText(/^6\d%$/);
  await phone.locator("iframe").contentFrame().getByRole("button").tap();
  await expect(phone.locator("iframe").contentFrame().getByRole("button")).toHaveText("Booked");
  await client.screenshot({ path: ".verify/proof/board-phone-one.png" });
  await proof("the team's view");
  await outside.close();
});

test("a comment on the board itself keeps its pin when the board comes back where it was", async ({ page, agent }) => {
  const board = await agent.create("Home pages", homePages);
  const content = pageContent(page);
  const logo = content.getByRole("img", { name: "Logo" });
  await page.goto(`/a/${board.id}`);
  await openComments(page);
  await commentOn(page, () => logo.click(), "Which one is newer?");
  await expect(pin(page, 1)).toBeVisible();
  await content.getByRole("button", { name: "Zoom out" }).click();
  await agent.save(board, { "copper.html": "<!doctype html><h1>Another one</h1>" });
  await expect(page.locator("iframe")).toHaveAttribute("src", /#@/, { timeout: 10_000 });
  await expect(logo).toBeVisible();
  await expect(pin(page, 1)).toBeVisible();
});
