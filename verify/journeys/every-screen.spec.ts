import { expect, pageContent, test } from "../fixtures.ts";
import { heading } from "../samples.ts";

const LONG_TITLE = "Everything we know about the spring package, its price, and what changed since the last review";

for (const { name, width, height, colorScheme } of [
  { name: "phone", width: 360, height: 740, colorScheme: "light" as const },
  { name: "dark desktop", width: 1280, height: 800, colorScheme: "dark" as const },
]) {
  test(`the list and a page fit a ${name} screen`, async ({ page, agent, proof }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme });
    const { id } = await agent.create(LONG_TITLE, heading("Spring package"));
    for (const path of ["/", `/a/${id}`]) {
      await page.goto(path);
      await expect(page.getByText(LONG_TITLE).first()).toBeVisible();
      if (path !== "/") await expect(pageContent(page).getByRole("heading")).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      await proof(path === "/" ? "list" : "page");
    }
  });
}

for (const { name, width, height } of [
  { name: "phone", width: 360, height: 740 },
  { name: "laptop", width: 1280, height: 800 },
]) {
  test(`an error in the header leaves the title alone on a ${name}`, async ({ page, agent, appErrors, proof }) => {
    await page.setViewportSize({ width, height });
    const { id } = await agent.create(LONG_TITLE, heading("Spring package"));
    const message = "This one can't be copied yet, because it is far too big to fit. Nothing was made. "
      .repeat(2)
      .trim();
    await page.route(/\/copy$/, (route) => route.fulfill({ status: 400, json: { message } }));
    await page.goto(`/a/${id}`);
    await expect(pageContent(page).getByRole("heading")).toBeVisible();
    const title = page.getByRole("heading", { name: LONG_TITLE });
    const before = await title.boundingBox();
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("menuitem", { name: "Make a copy" }).click();
    await expect(page.getByRole("alert")).toHaveText(message);
    await proof("error");
    expect(await title.boundingBox()).toEqual(before);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(pageContent(page).getByRole("heading")).toBeInViewport();
    expect(appErrors.splice(0)).toEqual([expect.stringContaining("400")]);
  });
}
