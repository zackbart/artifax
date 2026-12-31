import type { Page } from "@playwright/test";
import { commentOn, discussion, openComments } from "../commenting.ts";
import { expect, pageContent, test } from "../fixtures.ts";
import { pitch } from "../samples.ts";

const PRICES = `<!doctype html><html><head><title>Prices</title></head><body style="font: 20px system-ui; margin: 3rem">
<h1>Spring prices</h1>
<ul><li>Gutters <b>$180</b></li><li>Windows <b>$180</b></li></ul>
<p>Fish &amp; chips
   for <em>everyone</em></p>
<p id="made"></p>
<button onclick="this.textContent = 'Pressed'"><span>Book now</span></button>
<script>document.querySelector("#made").textContent = "Made by code"</script>
</body></html>`;

interface Read {
  readonly updatedBy: string;
  readonly files: ReadonlyArray<{ readonly path: string; readonly text?: string }>;
}

const panel = (page: Page) => page.getByRole("complementary", { name: "Edit" });
const words = (page: Page) => panel(page).getByLabel("New words");
const openEdit = (page: Page) => page.getByRole("button", { name: /^Edit/ }).click();

test("someone fixes words by hand, and only those words change", async ({ page, agent, proof }) => {
  const { id } = await agent.create("Prices", { "index.html": PRICES });
  const file = async () => {
    const read = await agent.call<Read>("read_artifact", { id, paths: ["index.html"] });
    return read.files[0]!.text;
  };
  await page.goto(`/a/${id}`);
  const content = pageContent(page);
  await content.locator("body").evaluate(() => Object.assign(window, { kept: true }));
  await openEdit(page);
  const price = content.getByText("$180").nth(1);
  await price.click();
  await expect(words(page)).toHaveValue("$180");
  await expect(words(page)).toBeFocused();
  await words(page).fill("$160");
  await expect(content.getByText("$160")).toBeVisible();
  await proof("before saving");
  expect(await file()).toBe(PRICES);
  await page.keyboard.press("Enter");
  await expect(words(page)).toBeHidden();
  await expect.poll(file).toBe(PRICES.replace("Windows <b>$180", "Windows <b>$160"));

  await content.getByText("Fish & chips").click();
  await expect(words(page)).toHaveValue("Fish & chips for");
  await words(page).fill("Pie & mash < for");
  await panel(page).getByRole("button", { name: "Save" }).click();
  await expect(content.getByText("Pie & mash < for everyone")).toBeVisible();
  await expect.poll(file).toContain("<p>Pie &amp; mash &lt; for <em>everyone</em></p>");

  await content.getByRole("button", { name: "Book now" }).click();
  await expect(words(page)).toHaveValue("Book now");
  await words(page).fill("Something else");
  await panel(page).getByRole("button", { name: "Cancel" }).click();
  await expect(content.getByRole("button", { name: "Book now" })).toBeVisible();

  await panel(page).getByLabel("Title").fill("Spring prices");
  await page.keyboard.press("Enter");
  await expect(page.locator(".bar h1")).toHaveText("Spring prices");
  expect(await content.locator("body").evaluate(() => "kept" in window)).toBe(true);
});

test("words made by a page's code say so instead of pretending to change", async ({ page, agent, proof }) => {
  const { id } = await agent.create("Prices", { "index.html": PRICES });
  await page.goto(`/a/${id}`);
  await openEdit(page);
  await pageContent(page).getByText("Made by code").click();
  await expect(panel(page)).toContainText("made by the page's code");
  await proof("made by code");
  await panel(page).getByRole("button", { name: "Choose other words" }).click();
  await pageContent(page).getByRole("heading").click();
  await expect(words(page)).toHaveValue("Spring prices");
});

test("half-typed words survive a closed panel and an agent's save", async ({ page, agent }) => {
  const prices = await agent.create("Prices", { "index.html": PRICES });
  await page.goto(`/a/${prices.id}`);
  const content = pageContent(page);
  await openEdit(page);
  await content.getByRole("heading").click();
  await words(page).fill("Summer prices");
  await openComments(page);
  await expect(page.getByRole("button", { name: "Edit (unsaved)" })).toBeVisible();
  await agent.save(prices, { "index.html": PRICES.replace("Gutters", "Roofs") });
  await expect(page.getByText("There's a new version. Finish here to see it.")).toBeVisible();
  await openEdit(page);
  await expect(words(page)).toHaveValue("Summer prices");
  await page.keyboard.press("Enter");
  await expect(content.getByRole("heading", { name: "Summer prices" })).toBeVisible();
  await expect(content.getByText("Roofs")).toBeVisible();
});

test("words that repeat on a page that changed are never guessed at", async ({ page, agent, appErrors, proof }) => {
  const prices = await agent.create("Prices", { "index.html": PRICES });
  await page.goto(`/a/${prices.id}`);
  const content = pageContent(page);
  await openEdit(page);
  await content.getByText("$180").first().click();
  await words(page).fill("$200");
  const swapped = PRICES.replace("Gutters", "Doors").replace("Windows", "Gutters");
  await agent.save(prices, { "index.html": swapped });
  await page.keyboard.press("Enter");
  await expect(panel(page)).toContainText("nothing was saved. Choose the words again. You wrote: $200");
  await proof("the page changed");
  await panel(page).getByRole("button", { name: "Choose other words" }).click();
  await expect(content.getByText("Doors")).toBeVisible();
  await content.getByText("$180").nth(1).click();
  await words(page).fill("$200");
  await page.keyboard.press("Enter");
  await expect(words(page)).toBeHidden();
  const read = await agent.call<Read>("read_artifact", { id: prices.id, paths: ["index.html"] });
  expect(read.files[0]!.text).toBe(swapped.replace("Gutters <b>$180", "Gutters <b>$200"));
  appErrors.length = 0;
});

test("a slide's words can be fixed, and its comments and place stay", async ({ page, agent, proof }) => {
  const { id } = await agent.create("Spring pitch", pitch);
  await page.goto(`/a/${id}`);
  const content = pageContent(page);
  const price = content.getByRole("heading", { name: "$180 a visit" });
  await price.scrollIntoViewIfNeeded();
  await openComments(page);
  await commentOn(page, () => price.click(), "Too high");
  await openEdit(page);
  await price.click();
  await words(page).fill("$160 a visit");
  await proof("a slide");
  await page.keyboard.press("Enter");
  await expect(words(page)).toBeHidden();
  const read = await agent.call<Read>("read_artifact", { id, paths: ["slides/price.html"] });
  expect(read.files.find(({ path }) => path === "slides/price.html")?.text).toBe(
    pitch["slides/price.html"].replace("$180", "$160"),
  );
  await openComments(page);
  await expect(discussion(page, "Too high")).toContainText("changed since");
  await page.getByRole("button", { name: "Add a comment" }).click();
  await page.getByRole("button", { name: "Present" }).click();
  await expect(content.locator("#cover")).toBeHidden();
  await page.keyboard.press("Home");
  await expect(content.locator("#cover")).toBeVisible();
  await page.mouse.click(900, 400);
  await expect(content.locator("#plan")).toBeVisible();
});

test("a deck can be copied and changed without touching the original", async ({ page, agent, proof }) => {
  const original = await agent.create("Spring pitch", pitch);
  await page.goto(`/a/${original.id}`);
  await page.getByRole("button", { name: "More" }).click();
  await proof("the menu");
  await page.getByRole("menuitem", { name: "Make a copy" }).click();
  await expect(page.locator(".bar h1")).toHaveText("Copy of Spring pitch");
  const content = pageContent(page);
  await openEdit(page);
  await content.getByRole("heading", { name: "Clean gutters by April" }).click();
  await words(page).fill("Clean gutters by May");
  await page.keyboard.press("Enter");
  await expect(words(page)).toBeHidden();
  await page.goto(`/a/${original.id}`);
  await expect(content.getByRole("heading", { name: "Clean gutters by April" })).toBeVisible();
});

test("words can be fixed on a phone", async ({ page, agent, proof }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const { id } = await agent.create("Spring pitch", pitch);
  await page.goto(`/a/${id}`);
  await openEdit(page);
  await proof("choosing on a phone");
  const content = pageContent(page);
  await content.getByRole("heading", { name: "Clean gutters by April" }).click();
  await words(page).fill("Clean gutters by May");
  await proof("phone");
  expect((await page.locator(".bar h1").boundingBox())!.width).toBeGreaterThan(200);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await panel(page).getByRole("button", { name: "Save" }).click();
  await expect(words(page)).toBeHidden();
});
