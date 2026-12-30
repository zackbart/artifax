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
