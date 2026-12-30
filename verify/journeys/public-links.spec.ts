import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures.ts";
import { pitch } from "../samples.ts";

const panel = (page: Page) => page.getByRole("complementary", { name: "Share" });

const share = async (page: Page) => {
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Share outside the team" }).click();
  await panel(page).getByRole("button", { name: "Create a public link" }).click();
  return panel(page).getByLabel("Public link").inputValue();
};

test("someone shares a page with a client, then stops", async ({ page, agent, browser, proof }) => {
  const secret = `<h1>Spring offer</h1><p id="found"></p><script>
    const tries = { cookies: () => document.cookie, storage: () => localStorage.length };
    for (const [name, look] of Object.entries(tries)) try { look(); found.append(name + " open ") } catch { found.append(name + " blocked ") }
  </script>`;
  const saved = await agent.create("Offer for the bakery", { "index.html": secret });
  await page.goto(`/a/${saved.id}`);
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Share outside the team" }).click();
  await expect(panel(page)).toContainText("Only your team can open this");
  await proof("private");
  await panel(page).getByRole("button", { name: "Create a public link" }).click();
  const link = await panel(page).getByLabel("Public link").inputValue();
  await expect(page.locator(".bar").getByRole("button", { name: "Public" })).toBeVisible();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await panel(page).getByRole("button", { name: "Copy link" }).click();
  await expect(panel(page).getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
  await proof("public");

  const outside = await browser.newContext();
  const client = await outside.newPage();
  await client.goto(link);
  await expect(client.getByRole("heading", { name: "Spring offer" })).toBeVisible();
  await expect(client.locator("#found")).toHaveText("cookies blocked storage blocked ");
  await agent.save(saved, { "index.html": "<h1>Summer offer</h1>" });
  await client.reload();
  await expect(client.getByRole("heading", { name: "Summer offer" })).toBeVisible();

  await page.goto("/");
  await expect(page.getByRole("link", { name: /Offer for the bakery/ })).toContainText("Public");
  await page.goto(`/a/${saved.id}`);
  await page.getByRole("button", { name: "Public" }).click();
  await panel(page).getByRole("button", { name: "Turn off" }).click();
  await expect(panel(page)).toContainText("Only your team can open this");
  await client.reload();
  await expect(client.getByText("It may have been turned off")).toBeVisible();
  await outside.close();
});

test("a client can present shared slides and save them, without artifax around them", async ({
  page,
  agent,
  browser,
}) => {
  const { id } = await agent.create("Spring pitch", pitch);
  await page.goto(`/a/${id}`);
  const outside = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const client = await outside.newPage();
  await client.goto(await share(page));
  await expect(client).toHaveTitle("Spring pitch");
  await expect(client.getByRole("heading", { name: "Clean gutters by April" })).toBeVisible();
  await client.screenshot({ path: ".verify/proof/public-slides/1-client.png" });
  await client.evaluate(() => (window.print = () => document.body.setAttribute("data-printed", "")));
  await client.getByRole("button", { name: "Save as PDF" }).click();
  await expect(client.locator("body")).toHaveAttribute("data-printed", "");

  await client.getByRole("button", { name: "Present" }).click();
  await expect(client.locator("#plan")).toBeHidden();
  await expect(client.getByRole("button", { name: "Save as PDF" })).toBeHidden();
  await client.keyboard.press("ArrowRight");
  await expect(client.locator("#plan")).toBeVisible();
  await client.screenshot({ path: ".verify/proof/public-slides/2-presenting.png" });
  await client.keyboard.press("Escape");
  await expect(client.locator("#price")).toBeVisible();
  await expect(client.getByRole("button", { name: "Present" })).toBeVisible();
  const pdf = (await client.pdf({ preferCSSPageSize: true })).toString("latin1");
  expect(pdf.match(/\/MediaBox/g)).toHaveLength(3);
  await outside.close();
});

for (const { phone, isThere } of [
  { phone: "refuses", isThere: true },
  { phone: "doesn't have", isThere: false },
])
  test(`a client on a phone that ${phone} full screen can still present`, async ({ page, agent, browser }) => {
    const { id } = await agent.create("Spring pitch", pitch);
    await page.goto(`/a/${id}`);
    const outside = await browser.newContext({ viewport: { width: 360, height: 740 } });
    const client = await outside.newPage();
    await client.addInitScript((isThere) => {
      const refuse = isThere ? () => Promise.reject(new Error("no")) : undefined;
      Object.assign(Element.prototype, { requestFullscreen: refuse });
    }, isThere);
    await client.goto(await share(page));
    await client.getByRole("button", { name: "Present" }).click();
    await client.mouse.click(300, 370);
    await expect(client.locator("#plan")).toBeVisible();
    await client.screenshot({ path: ".verify/proof/public-slides/3-phone.png" });
    await client.getByRole("button", { name: "Done" }).click();
    await expect(client.locator("#cover")).toBeVisible();
    await expect(client.getByRole("button", { name: "Present" })).toBeVisible();
    await outside.close();
  });
