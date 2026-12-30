import { commentOn, openComments, pin } from "../commenting.ts";
import { expect, pageContent, test } from "../fixtures.ts";
import { eavesdrop } from "../samples.ts";

test("someone opens a brand kit and copies a color", async ({ page, agent, proof }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.route("https://fonts.googleapis.com/**", () => new Promise(() => {}));
  const { id } = await agent.create("Eavesdrop", eavesdrop);
  await page.goto("/");
  await expect(page.getByRole("link", { name: /Eavesdrop/ })).toContainText("Brand kit");
  await page.goto(`/a/${id}`);
  const kit = pageContent(page);
  await expect(kit.getByRole("img", { name: "On dark" })).toBeVisible();
  expect(await kit.locator(".first").evaluate((place) => getComputedStyle(place).backgroundColor)).toBe(
    "rgb(29, 59, 46)",
  );
  await proof("top");

  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await kit.getByRole("button", { name: "Copy #b5622d" }).click();
  await expect(kit.getByText("Copied #b5622d")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("#b5622d");
  await proof("copied");
  await kit.getByRole("heading", { name: "Rules" }).scrollIntoViewIfNeeded();
  await proof("the-rest");

  const file = page.context().waitForEvent("page");
  await kit.getByRole("link", { name: "Open the file" }).first().click();
  expect(new URL((await file).url()).pathname).toMatch(/\/logos\/light\.svg$/);
});

test("people comment on a color, and a brand kit fits a phone", async ({ page, agent, proof }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const { id } = await agent.create("Eavesdrop", eavesdrop);
  await page.goto(`/a/${id}`);
  const kit = pageContent(page);
  await expect(kit.getByRole("heading", { name: "Eavesdrop", level: 1 })).toBeVisible();
  const overflow = await kit.locator("html").evaluate((root) => root.scrollWidth - root.clientWidth);
  expect(overflow).toBe(0);
  await proof("phone");
  await openComments(page);
  await commentOn(page, () => kit.locator("#color-copper .swatch").click(), "Too close to the old one.");
  await kit.locator("#color-copper").scrollIntoViewIfNeeded();
  await expect(pin(page, 1)).toBeVisible();
  const { threads } = await agent.call<{ threads: unknown }>("list_comments", { id });
  expect(threads).toMatchObject([{ about: { selector: "#color-copper > div" } }]);
});

test("words artifax wrote from a brand kit are left to an agent", async ({ page, agent, proof }) => {
  const { id } = await agent.create("Eavesdrop", eavesdrop);
  await page.goto(`/a/${id}`);
  await page.getByRole("button", { name: "Edit" }).click();
  await pageContent(page).getByText("Gutter cleaning for old houses").click();
  await expect(page.getByRole("complementary", { name: "Edit" })).toContainText("comment");
  await proof("not-by-hand");
});
